import { useId } from 'react';

export interface DocumentTypeCheckboxProps {
  isScreenplay: boolean;
  onScreenplayChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function DocumentTypeCheckbox({ isScreenplay, onScreenplayChange, disabled }: DocumentTypeCheckboxProps) {
  const descriptionId = useId();
  return (
    <label className="flex items-start gap-2.5">
      <input
        type="checkbox"
        checked={isScreenplay}
        onChange={(event) => onScreenplayChange(event.target.checked)}
        disabled={disabled}
        aria-describedby={descriptionId}
        className="mt-0.5 h-4 w-4 shrink-0 accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
      />
      <span>
        <span className="block text-xs font-semibold text-slate-200">This document is a screenplay</span>
        <span id={descriptionId} className="mt-0.5 block text-[11px] text-slate-400">
          Leave unchecked for a regular document read by one narrator.
        </span>
      </span>
    </label>
  );
}
