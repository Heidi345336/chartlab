import { useState } from "react";
import { BOT_TEMPLATE, compileBot } from "@chartlab/engine";

interface Props { initial: string | null; onSave: (code: string) => void; onDelete?: () => void; onClose: () => void }

/** Paste or write a bot, check it, save it. Same API as the built-in bots, TypeScript or JavaScript. */
export function BotEditor({ initial, onSave, onDelete, onClose }: Props) {
  const [code, setCode] = useState(initial ?? BOT_TEMPLATE);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const check = () => {
    try {
      const b = compileBot(code, "check");
      setMsg({ ok: true, text: `Looks good: "${b.name}" with inputs ${Object.keys(b.inputs).join(", ") || "(none)"}.` });
      return true;
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); return false; }
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const t = e.currentTarget, s = t.selectionStart, en = t.selectionEnd;
      setCode(code.slice(0, s) + "  " + code.slice(en));
      requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 2; });
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (check()) onSave(code); }
    e.stopPropagation();
  };
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal bot-editor" onClick={(e) => e.stopPropagation()}>
        <h3>{initial ? "Edit bot" : "New bot"}</h3>
        <p className="hint">Write or paste your bot below. Its <b>inputs</b> become settings you can change in the Backtest panel. Saved bots stay in this browser.</p>
        <textarea spellCheck={false} value={code} onChange={(e) => { setCode(e.target.value); setMsg(null); }} onKeyDown={onKey} />
        {msg && <div className={`bot-msg ${msg.ok ? "pos" : "neg"}`}>{msg.text}</div>}
        <div className="row">
          {onDelete && <button className="danger" onClick={() => { if (window.confirm("Delete this bot?")) onDelete(); }}>Delete</button>}
          <span className="spacer" />
          <button onClick={check}>Check</button>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => { if (check()) onSave(code); }}>Save bot</button>
        </div>
      </div>
    </div>
  );
}
