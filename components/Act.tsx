"use client";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { newId, send, toast } from "./client";

export type Option = { value: string | number; label: string };
export type Field = {
  name: string; label: string; type?: "text" | "number" | "date" | "select" | "textarea" | "password" | "rows";
  options?: Option[]; value?: string | number | null; required?: boolean; hint?: string; step?: string; min?: number; max?: number;
  when?: [string, string]; columns?: Field[]; rows?: Record<string, any>[]; wide?: boolean; placeholder?: string;
};
type Props = { path: string; label: string; title?: string; fields?: Field[]; extra?: Record<string, unknown>; submit?: string; kind?: string; note?: string; done?: string; wide?: boolean };

/** 버튼을 누르면 입력 창이 열리고 저장까지 처리합니다. 업무 화면의 모든 입력이 이것을 씁니다. */
export default function Act({ path, label, title, fields = [], extra, submit, kind = "", note, done, wide }: Props) {
  const router = useRouter(), dlg = useRef<HTMLDialogElement>(null), rid = useRef("");
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [secret, setSecret] = useState("");
  const [v, setV] = useState<Record<string, any>>({});
  const uid = useId();
  useEffect(() => { if (open) dlg.current?.showModal(); }, [open]);

  function start() {
    rid.current = newId(); setErr(""); setSecret("");
    setV(Object.fromEntries(fields.map((f) => [f.name, f.type === "rows" ? (f.rows?.length ? f.rows : [{}]) : (f.value ?? "")])));
    setOpen(true);
  }
  const shut = () => { dlg.current?.close(); setOpen(false); };
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr("");
    try {
      const r = await send(path, { ...v, ...extra }, rid.current);
      if (r.secret) { setSecret(r.secret); router.refresh(); return; }
      shut(); toast(r.message ?? done ?? "저장했습니다");
      if (r.go) router.push(r.go);
      router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const input = (f: Field, val: any, on: (x: any) => void, id?: string) => {
    const p = { id, "aria-label": id ? undefined : f.label, value: val ?? "", required: f.required !== false, onChange: (e: any) => on(e.target.value) };
    if (f.type === "select") return <select {...p}><option value="">{f.placeholder ?? "선택하세요"}</option>{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
    if (f.type === "textarea") return <textarea {...p} />;
    return <input {...p} type={f.type ?? "text"} step={f.type === "number" ? (f.step ?? "1") : undefined} min={f.min} max={f.max} placeholder={f.placeholder} autoComplete={f.type === "password" ? "new-password" : "off"} />;
  };
  return (
    <>
      <button type="button" className={`btn ${kind}`} onClick={start}>{label}</button>
      {open && (
        <dialog ref={dlg} className={wide ? "wide" : ""} onClose={() => setOpen(false)} aria-labelledby={uid}>
          <form onSubmit={save}>
            <h2 id={uid}>{title ?? label}</h2>
            {secret ? (
              <><p>이 키는 지금만 볼 수 있습니다. 설비 연결 프로그램에 넣어 두세요.</p><code className="secret">{secret}</code><div className="acts"><button type="button" className="btn main" onClick={shut}>닫기</button></div></>
            ) : (
              <>
                {note && <p>{note}</p>}
                {fields.filter((f) => !f.when || String(v[f.when[0]]) === f.when[1]).map((f) => f.type === "rows" ? (
                  <div className="f" key={f.name}>
                    <span>{f.label}</span>
                    <div className="rows">
                      {(v[f.name] ?? []).map((r: any, i: number) => (
                        <div className="r" key={i}>
                          {f.columns!.map((c) => <div key={c.name} className={c.wide ? "wd" : ""}>{input({ ...c, label: `${i + 1}번째 ${c.label}` , placeholder: c.placeholder ?? c.label }, r[c.name], (x) => setV((s) => ({ ...s, [f.name]: s[f.name].map((y: any, k: number) => (k === i ? { ...y, [c.name]: x } : y)) })))}</div>)}
                          <button type="button" className="btn sm" aria-label={`${i + 1}번째 줄 삭제`} onClick={() => setV((s) => ({ ...s, [f.name]: s[f.name].filter((_: any, k: number) => k !== i) }))}>삭제</button>
                        </div>
                      ))}
                      <div><button type="button" className="btn sm" onClick={() => setV((s) => ({ ...s, [f.name]: [...s[f.name], {}] }))}>줄 추가</button></div>
                    </div>
                    {f.hint && <small>{f.hint}</small>}
                  </div>
                ) : (
                  <div className="f" key={f.name}>
                    <label htmlFor={`${uid}${f.name}`}>{f.label}{f.required === false && <small> (선택)</small>}</label>
                    {input(f, v[f.name], (x) => setV((s) => ({ ...s, [f.name]: x })), `${uid}${f.name}`)}
                    {f.hint && <small>{f.hint}</small>}
                  </div>
                ))}
                {err && <p className="err" role="alert">{err}</p>}
                <div className="acts"><button type="button" className="btn" onClick={shut}>닫기</button><button className={`btn main ${kind.includes("bad") ? "bad" : ""}`} disabled={busy}>{busy ? "저장 중" : (submit ?? label)}</button></div>
              </>
            )}
          </form>
        </dialog>
      )}
    </>
  );
}
