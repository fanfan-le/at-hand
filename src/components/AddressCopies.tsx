import { useMemo } from "react";
import { Copy } from "lucide-react";
import { addresses } from "../recordTools";

interface Props {
  /** Plain text from the current record or editable OCR output. */
  text: string;
  /** Copy just the selected address, following the host view's success behavior. */
  copy: (value: string, label: string) => void;
  /** Keep the OCR result stable during an in-flight clipboard write. */
  busy?: boolean;
}

// Show one action per distinct address and keep the original text available.
export function AddressCopies({ text, copy, busy }: Props) {
  const items = useMemo(() => addresses(text), [text]);
  if (!items.length) return null;
  return (
    <div className="address-copies" role="group" aria-label="单独复制地址">
      {items.map(({ value, label }) => (
        <button key={value} disabled={busy} title={value} onClick={() => copy(value, label)}>
          <span>{label}</span>
          <strong className="min-w-0 flex-1 truncate text-left font-medium">{value}</strong>
          <Copy size={14} aria-label="复制" />
        </button>
      ))}
    </div>
  );
}
