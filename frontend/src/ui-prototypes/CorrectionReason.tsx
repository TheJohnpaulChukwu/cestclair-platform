export function CorrectionReason({
  options,
  required,
  preset,
  choose,
  note,
  write,
}: {
  options: string[];
  required: boolean;
  preset: string;
  choose: (s: string) => void;
  note: string;
  write: (s: string) => void;
}) {
  return (
    <>
      <label>
        Reason {required ? "(required)" : "(optional)"}
        <select
          aria-label="Reason"
          required={required}
          value={preset}
          onChange={(e) => {
            choose(e.target.value);
            if (!e.target.value) write("");
          }}
        >
          <option value="">Select a reason</option>
          {[...options, "Other"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      {preset && (
        <label>
          Note {preset === "Other" ? "(required)" : "(optional)"}
          <input
            aria-label="Note"
            required={preset === "Other"}
            value={note}
            maxLength={180}
            onChange={(e) => write(e.target.value)}
            placeholder="What did you check?"
          />
        </label>
      )}
    </>
  );
}
