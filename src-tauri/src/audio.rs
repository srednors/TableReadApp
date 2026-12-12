use std::{
    io::{ErrorKind, SeekFrom},
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    fs::{self, File, OpenOptions},
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt, BufWriter},
    process::Command,
};

const WAV_HEADER_BYTES: usize = 44;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParsedWavPcm {
    pub sample_rate: u32,
    pub num_channels: u16,
    pub bits_per_sample: u16,
    pub data_offset: usize,
    pub data_size: u64,
    pub header_data_size: u32,
}

pub fn parse_wav_header(buf: &[u8], file_size: u64) -> Option<ParsedWavPcm> {
    if buf.len() < WAV_HEADER_BYTES {
        return None;
    }
    if &buf[0..4] != b"RIFF" || &buf[8..12] != b"WAVE" {
        return None;
    }

    let mut offset = 12usize;
    let mut audio_format = 0u16;
    let mut num_channels = 0u16;
    let mut sample_rate = 0u32;
    let mut bits_per_sample = 0u16;
    let mut data_offset: Option<usize> = None;
    let mut data_size = 0u64;
    let mut header_data_size = 0u32;

    while offset + 8 <= buf.len() {
        let chunk_id = &buf[offset..offset + 4];
        let chunk_size = u32::from_le_bytes(buf[offset + 4..offset + 8].try_into().ok()?);
        let payload_offset = offset + 8;

        if chunk_id == b"fmt " && chunk_size >= 16 && payload_offset + 16 <= buf.len() {
            audio_format =
                u16::from_le_bytes(buf[payload_offset..payload_offset + 2].try_into().ok()?);
            num_channels =
                u16::from_le_bytes(buf[payload_offset + 2..payload_offset + 4].try_into().ok()?);
            sample_rate =
                u32::from_le_bytes(buf[payload_offset + 4..payload_offset + 8].try_into().ok()?);
            bits_per_sample =
                u16::from_le_bytes(buf[payload_offset + 14..payload_offset + 16].try_into().ok()?);
        } else if chunk_id == b"data" {
            data_offset = Some(payload_offset);
            header_data_size = chunk_size;
            let available = file_size.saturating_sub(payload_offset as u64);
            data_size = available.min(chunk_size as u64);
            break;
        }

        let padded_size = (chunk_size as usize) + ((chunk_size as usize) % 2);
        offset = payload_offset.checked_add(padded_size)?;
    }

    let data_offset = data_offset?;
    if audio_format != 1
        || bits_per_sample != 16
        || num_channels < 1
        || sample_rate == 0
        || data_size < 2
    {
        return None;
    }

    Some(ParsedWavPcm {
        sample_rate,
        num_channels,
        bits_per_sample,
        data_offset,
        data_size,
        header_data_size,
    })
}

pub fn create_pcm_wav_header(sample_rate: u32, num_channels: u16, data_size: u32) -> [u8; 44] {
    let mut header = [0u8; WAV_HEADER_BYTES];
    let block_align = num_channels * 2;
    let byte_rate = sample_rate * (block_align as u32);
    header[0..4].copy_from_slice(b"RIFF");
    header[4..8].copy_from_slice(&(36u32.saturating_add(data_size)).to_le_bytes());
    header[8..16].copy_from_slice(b"WAVEfmt ");
    header[16..20].copy_from_slice(&16u32.to_le_bytes());
    header[20..22].copy_from_slice(&1u16.to_le_bytes());
    header[22..24].copy_from_slice(&num_channels.to_le_bytes());
    header[24..28].copy_from_slice(&sample_rate.to_le_bytes());
    header[28..32].copy_from_slice(&byte_rate.to_le_bytes());
    header[32..34].copy_from_slice(&block_align.to_le_bytes());
    header[34..36].copy_from_slice(&16u16.to_le_bytes());
    header[36..40].copy_from_slice(b"data");
    header[40..44].copy_from_slice(&data_size.to_le_bytes());
    header
}

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    async fn create(parent: &Path, prefix: &str) -> Result<Self, String> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id();
        for attempt in 0..16u32 {
            let candidate = parent.join(format!("{prefix}{nanos}-{pid}-{attempt}"));
            match fs::create_dir(&candidate).await {
                Ok(()) => return Ok(Self { path: candidate }),
                Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
                Err(err) => return Err(err.to_string()),
            }
        }
        Err("Could not create temporary audio directory.".into())
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
    }
}

async fn inspect_pcm(file: &mut File) -> Result<Option<ParsedWavPcm>, String> {
    let file_size = file.metadata().await.map_err(|e| e.to_string())?.len();
    let prefix_len = file_size.min(4096) as usize;
    let mut prefix = vec![0u8; prefix_len];
    file.seek(SeekFrom::Start(0))
        .await
        .map_err(|e| e.to_string())?;
    let mut read_total = 0usize;
    while read_total < prefix_len {
        let n = file
            .read(&mut prefix[read_total..])
            .await
            .map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        read_total += n;
    }
    let Some(info) = parse_wav_header(&prefix[..read_total], file_size) else {
        return Ok(None);
    };
    let frame_bytes = (info.num_channels as u64) * 2;
    if info.data_size % frame_bytes != 0 || info.data_size != info.header_data_size as u64 {
        return Ok(None);
    }
    Ok(Some(info))
}

async fn run_command_with_timeout(program: &str, args: &[String], timeout: Duration) -> Result<(), String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    let output = tokio::time::timeout(timeout, cmd.output())
        .await
        .map_err(|_| format!("{program} timed out."))?
        .map_err(|e| {
            if e.kind() == ErrorKind::NotFound {
                "ENOENT".to_string()
            } else {
                e.to_string()
            }
        })?;
    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(stderr.trim().to_string())
    }
}

async fn convert_to_pcm(
    source: &Path,
    destination: &Path,
    format: Option<(u32, u16)>,
) -> Result<(), String> {
    let timeout = Duration::from_secs(30);
    let source_str = source.to_string_lossy().into_owned();
    let dest_str = destination.to_string_lossy().into_owned();

    if cfg!(target_os = "macos") {
        let encoding = match format {
            Some((sample_rate, _)) => format!("LEI16@{sample_rate}"),
            None => "LEI16".to_string(),
        };
        let mut args = vec![
            "-f".to_string(),
            "WAVE".to_string(),
            "-d".to_string(),
            encoding,
            "--no-filler".to_string(),
            "--src-complexity".to_string(),
            "minp".to_string(),
        ];
        if let Some((_, num_channels)) = format {
            args.push("-c".to_string());
            args.push(num_channels.to_string());
        }
        args.push(source_str.clone());
        args.push(dest_str.clone());
        if run_command_with_timeout("/usr/bin/afconvert", &args, timeout)
            .await
            .is_ok()
        {
            return Ok(());
        }
        let _ = fs::remove_file(destination).await;
    }

    let candidates = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "ffmpeg"];
    for executable in candidates {
        let mut args = vec![
            "-nostdin".to_string(),
            "-v".to_string(),
            "error".to_string(),
            "-y".to_string(),
            "-i".to_string(),
            source_str.clone(),
            "-vn".to_string(),
            "-c:a".to_string(),
            "pcm_s16le".to_string(),
        ];
        if let Some((sample_rate, num_channels)) = format {
            args.push("-ar".to_string());
            args.push(sample_rate.to_string());
            args.push("-ac".to_string());
            args.push(num_channels.to_string());
        }
        args.push(dest_str.clone());
        match run_command_with_timeout(executable, &args, timeout).await {
            Ok(()) => return Ok(()),
            Err(err) if err == "ENOENT" => continue,
            Err(_) => break,
        }
    }

    Err("A saved audio part could not be decoded. Regenerate that part and try again.".into())
}

#[tauri::command]
pub async fn audio_get_duration(file_path: String) -> Result<Option<f64>, String> {
    let path = PathBuf::from(&file_path);
    let mut file = match File::open(&path).await {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Ok(None),
    };
    if let Ok(Some(info)) = inspect_pcm(&mut file).await {
        let denom = (info.sample_rate as f64) * (info.num_channels as f64) * 2.0;
        return Ok(Some((info.data_size as f64) / denom));
    }
    drop(file);

    let temp = TempDirGuard::create(&std::env::temp_dir(), "tableread-audio-probe-").await?;
    let converted = temp.path.join("decoded.wav");
    if convert_to_pcm(&path, &converted, None).await.is_err() {
        return Ok(None);
    }
    let Ok(mut decoded) = File::open(&converted).await else {
        return Ok(None);
    };
    match inspect_pcm(&mut decoded).await {
        Ok(Some(info)) => {
            let denom = (info.sample_rate as f64) * (info.num_channels as f64) * 2.0;
            Ok(Some((info.data_size as f64) / denom))
        }
        _ => Ok(None),
    }
}

#[tauri::command]
pub async fn audio_export_wav(source_paths: Vec<String>, destination: String) -> Result<(), String> {
    if source_paths.is_empty() {
        return Err("There are no audio parts to export.".into());
    }
    let dest_path = PathBuf::from(&destination);
    let parent = dest_path
        .parent()
        .ok_or_else(|| "Invalid destination path.".to_string())?;
    let temp = TempDirGuard::create(parent, ".tableread-audio-").await?;
    let output_path = temp.path.join("screenplay.wav");
    let converted_path = temp.path.join("converted.wav");

    let output_file = OpenOptions::new()
        .create(true)
        .truncate(true)
        .read(true)
        .write(true)
        .open(&output_path)
        .await
        .map_err(|e| e.to_string())?;
    let mut writer = BufWriter::new(output_file);
    writer
        .write_all(&[0u8; WAV_HEADER_BYTES])
        .await
        .map_err(|e| e.to_string())?;

    let mut format: Option<(u32, u16)> = None;
    let mut total_bytes: u64 = 0;
    let mut copy_buf = vec![0u8; 64 * 1024];

    for (index, source) in source_paths.iter().enumerate() {
        let part_num = index + 1;
        let source_path = Path::new(source);
        let mut file = match File::open(source_path).await {
            Ok(f) => f,
            Err(err) if err.kind() == ErrorKind::NotFound => {
                return Err(format!(
                    "Audio part {part_num} is missing. Process it and try again."
                ));
            }
            Err(err) => {
                return Err(format!("Could not export audio part {part_num}. {err}"));
            }
        };

        let mut info = inspect_pcm(&mut file)
            .await
            .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
        let needs_conversion = match (info, format) {
            (None, _) => true,
            (Some(i), Some((sr, ch))) => i.sample_rate != sr || i.num_channels != ch,
            (Some(_), None) => false,
        };

        if needs_conversion {
            let original = info;
            drop(file);
            convert_to_pcm(source_path, &converted_path, format)
                .await
                .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
            file = File::open(&converted_path)
                .await
                .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
            info = inspect_pcm(&mut file)
                .await
                .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
            if let (Some(orig), Some(conv)) = (original, info) {
                let source_sec =
                    (orig.data_size as f64) / ((orig.sample_rate as f64) * (orig.num_channels as f64) * 2.0);
                let conv_sec =
                    (conv.data_size as f64) / ((conv.sample_rate as f64) * (conv.num_channels as f64) * 2.0);
                if (source_sec - conv_sec).abs() > 0.05 {
                    let _ = fs::remove_file(&converted_path).await;
                    return Err(format!(
                        "Could not export audio part {part_num}. Audio conversion changed the part’s duration."
                    ));
                }
            }
        }

        let Some(info) = info else {
            let _ = fs::remove_file(&converted_path).await;
            return Err(format!(
                "Could not export audio part {part_num}. Unsupported audio format."
            ));
        };
        if let Some((sr, ch)) = format {
            if info.sample_rate != sr || info.num_channels != ch {
                let _ = fs::remove_file(&converted_path).await;
                return Err(format!(
                    "Could not export audio part {part_num}. Unsupported audio format."
                ));
            }
        } else {
            format = Some((info.sample_rate, info.num_channels));
        }

        if total_bytes + info.data_size > (u32::MAX as u64) - 36 {
            let _ = fs::remove_file(&converted_path).await;
            return Err(format!(
                "Could not export audio part {part_num}. The screenplay audio exceeds the WAV format’s 4 GB limit."
            ));
        }

        file.seek(SeekFrom::Start(info.data_offset as u64))
            .await
            .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
        let mut remaining = info.data_size;
        while remaining > 0 {
            let to_read = (remaining as usize).min(copy_buf.len());
            let n = file
                .read(&mut copy_buf[..to_read])
                .await
                .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
            if n == 0 {
                let _ = fs::remove_file(&converted_path).await;
                return Err(format!(
                    "Could not export audio part {part_num}. The saved audio changed during export."
                ));
            }
            writer
                .write_all(&copy_buf[..n])
                .await
                .map_err(|e| format!("Could not export audio part {part_num}. {e}"))?;
            remaining -= n as u64;
        }
        total_bytes += info.data_size;
        drop(file);
        let _ = fs::remove_file(&converted_path).await;
    }

    writer.flush().await.map_err(|e| e.to_string())?;
    let mut output_file = writer.into_inner();
    let actual_size = output_file
        .metadata()
        .await
        .map_err(|e| e.to_string())?
        .len();
    if actual_size != (WAV_HEADER_BYTES as u64) + total_bytes {
        return Err("A saved audio part changed during export.".into());
    }

    let (sample_rate, num_channels) = format.ok_or_else(|| "Unsupported audio format.".to_string())?;
    let header = create_pcm_wav_header(sample_rate, num_channels, total_bytes as u32);
    output_file
        .seek(SeekFrom::Start(0))
        .await
        .map_err(|e| e.to_string())?;
    output_file
        .write_all(&header)
        .await
        .map_err(|e| e.to_string())?;
    output_file.flush().await.map_err(|e| e.to_string())?;
    drop(output_file);

    fs::rename(&output_path, &dest_path)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_wav(sample_rate: u32, num_channels: u16, payload: &[u8]) -> Vec<u8> {
        let header = create_pcm_wav_header(sample_rate, num_channels, payload.len() as u32);
        let mut out = Vec::with_capacity(44 + payload.len());
        out.extend_from_slice(&header);
        out.extend_from_slice(payload);
        out
    }

    #[test]
    fn parses_valid_pcm_header() {
        let wav = build_wav(24_000, 1, &[1u8; 48_000]);
        let parsed = parse_wav_header(&wav, wav.len() as u64).unwrap();
        assert_eq!(parsed.sample_rate, 24_000);
        assert_eq!(parsed.num_channels, 1);
        assert_eq!(parsed.bits_per_sample, 16);
        assert_eq!(parsed.data_offset, 44);
        assert_eq!(parsed.data_size, 48_000);
    }

    #[tokio::test]
    async fn measures_duration_and_exports_repeated_parts_and_preserves_existing_on_missing() {
        let dir = TempDirGuard::create(&std::env::temp_dir(), "tableread-rust-audio-test-")
            .await
            .unwrap();
        let a_path = dir.path.join("a.wav");
        let b_path = dir.path.join("b.wav");
        let out_path = dir.path.join("out.wav");

        let a_pcm = vec![1u8; 48_000];
        let b_pcm = vec![2u8; 24_000];
        fs::write(&a_path, build_wav(24_000, 1, &a_pcm))
            .await
            .unwrap();
        fs::write(&b_path, build_wav(24_000, 1, &b_pcm))
            .await
            .unwrap();

        let dur = audio_get_duration(a_path.to_string_lossy().into_owned())
            .await
            .unwrap();
        assert_eq!(dur, Some(1.0));

        audio_export_wav(
            vec![
                b_path.to_string_lossy().into_owned(),
                a_path.to_string_lossy().into_owned(),
                b_path.to_string_lossy().into_owned(),
            ],
            out_path.to_string_lossy().into_owned(),
        )
        .await
        .unwrap();

        let exported = fs::read(&out_path).await.unwrap();
        let info = parse_wav_header(&exported, exported.len() as u64).unwrap();
        assert_eq!(info.data_size, 96_000);
        assert_eq!(
            &exported[44..],
            [b_pcm.as_slice(), a_pcm.as_slice(), b_pcm.as_slice()]
                .concat()
                .as_slice()
        );

        let err = audio_export_wav(
            vec![
                a_path.to_string_lossy().into_owned(),
                dir.path.join("missing.wav").to_string_lossy().into_owned(),
            ],
            out_path.to_string_lossy().into_owned(),
        )
        .await
        .unwrap_err();
        assert!(err.contains("Audio part 2 is missing"));
        // Earlier export must still be intact
        assert_eq!(fs::read(&out_path).await.unwrap().len(), 44 + 96_000);
    }
}
