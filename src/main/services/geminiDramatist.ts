import { configStore } from './configStore';
import { cacheManager } from './cacheManager';

export class GeminiDramatistService {
  public async dramatizeChunk(
    promptText: string,
    dramatistHash: string,
    customSystemPrompt?: string
  ): Promise<string> {
    // 1. Check cache first
    const cached = cacheManager.getDramatistText(dramatistHash);
    if (cached && cached.trim()) {
      return cached;
    }

    const config = configStore.get();
    const apiKey = config.geminiApiKey;
    if (!apiKey || !apiKey.trim()) {
      throw new Error('Gemini API key is not configured. Please open Settings and enter your Google AI Studio API key.');
    }

    const model = config.dramatistModel || 'gemini-3.8-flash';
    const systemPrompt = customSystemPrompt || config.dramatistSystemPrompt;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${apiKey}`;

    const payload = {
      system_instruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          parts: [{ text: promptText }]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 8192
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
      ]
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      let errMsg = `Gemini Dramatist API error (HTTP ${res.status})`;
      try {
        const json = JSON.parse(errText);
        if (json.error?.message) {
          errMsg += `: ${json.error.message}`;
        }
      } catch {
        errMsg += `: ${errText.substring(0, 200)}`;
      }
      throw new Error(errMsg);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
      throw new Error('Gemini API returned an empty response.');
    }

    const textParts = candidate.content.parts
      .map((p: any) => {
        if (p.thought) return '';
        return p.text || '';
      })
      .join('');

    const result = textParts.trim();
    if (!result) {
      throw new Error('Gemini response candidate contained no text.');
    }

    // Save to cache
    cacheManager.saveDramatistText(dramatistHash, result);

    return result;
  }
}

export const geminiDramatistService = new GeminiDramatistService();
