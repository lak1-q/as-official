import { Plus } from "lucide-react";
import { SchemeView } from "@/components/scheme-view";
import type { LdCoil, LdContact, LdModel, LdRung } from "@/lib/plc";
import { variableSuggestions } from "@/lib/plc";
import type { RungItem, Scheme, SchemeElement } from "@/lib/types";
import { MiniButton, MiniInput, MiniSelect, RemoveButton, Suggestions } from "./controls";
import { VariablesEditor } from "./variables-editor";

const CONTACT_LABEL: Record<LdContact["kind"], string> = { no: "НО ─| |─", nc: "НЗ ─|/|─", p: "фронт ↑", n: "спад ↓" };
const COIL_LABEL: Record<LdCoil["kind"], string> = {
  out: "Катушка ( )", neg: "Инверсная (/)", set: "Установка (S)", reset: "Сброс (R)",
  ton: "Таймер TON", tof: "Таймер TOF", tp: "Импульс TP", ctu: "Счётчик CTU",
};

function coilCaption(coil: LdCoil): string {
  switch (coil.kind) {
    case "out":
      return coil.var;
    case "neg":
      return `/ ${coil.var}`;
    case "set":
      return `S ${coil.var}`;
    case "reset":
      return `R ${coil.var}`;
    case "ctu":
      return `CTU ${coil.var} PV=${coil.pv ?? 10}`;
    default:
      return `${coil.kind.toUpperCase()} ${coil.var} ${coil.pt ?? "T#1s"}`;
  }
}

/** Ступень LD → схема для SchemeView: контакты — слоты, параллельные ветви — parallel. */
export function rungToScheme(rung: LdRung): { scheme: Pick<Scheme, "rung" | "slots" | "elements">; values: Record<string, string> } {
  const items: RungItem[] = [];
  const elements: SchemeElement[] = [];
  const slots: Record<string, string> = {};
  const values: Record<string, string> = {};
  let n = 0;
  const contactSlot = (contact: LdContact) => {
    const id = `c${n++}`;
    elements.push({ id: `e_${id}`, symbol: contact.kind === "nc" ? "nc" : "no", label: contact.var });
    slots[id] = contact.kind === "p" ? `↑ ${contact.var}` : contact.kind === "n" ? `↓ ${contact.var}` : contact.var;
    values[id] = `e_${id}`;
    return id;
  };
  for (const block of rung.blocks) {
    const branches = block.filter((b) => b.length > 0);
    if (branches.length === 1) items.push(...branches[0].map(contactSlot));
    else if (branches.length > 1) items.push({ parallel: branches.map((b) => b.map(contactSlot)) });
  }
  elements.push({ id: "e_coil", symbol: "coil", label: rung.coil.var });
  slots.coil = coilCaption(rung.coil);
  values.coil = "e_coil";
  items.push("coil");
  return { scheme: { rung: items, slots, elements }, values };
}

type Props = { value: LdModel; onChange: (m: LdModel) => void };

export function LdEditor({ value, onChange }: Props) {
  const instances = value.rungs
    .filter((r) => ["ton", "tof", "tp", "ctu"].includes(r.coil.kind))
    .map((r) => ({ name: r.coil.var, type: r.coil.kind.toUpperCase() }));
  const names = variableSuggestions(value.variables, instances);
  const setRung = (i: number, rung: LdRung) => onChange({ ...value, rungs: value.rungs.map((r, j) => (j === i ? rung : r)) });

  return (
    <div className="grid gap-4" data-testid="ld-editor">
      <VariablesEditor value={value.variables} onChange={(variables) => onChange({ ...value, variables })} />
      <Suggestions id="ld-names" names={names} />
      {value.rungs.map((rung, i) => (
        <RungEditor
          key={i}
          index={i}
          rung={rung}
          onChange={(r) => setRung(i, r)}
          onRemove={() => onChange({ ...value, rungs: value.rungs.filter((_, j) => j !== i) })}
        />
      ))}
      <MiniButton
        className="justify-self-start"
        onClick={() =>
          onChange({ ...value, rungs: [...value.rungs, { blocks: [[[{ var: names[0] ?? "", kind: "no" }]]], coil: { var: "", kind: "out" } }] })
        }
      >
        <Plus aria-hidden /> Ступень
      </MiniButton>
    </div>
  );
}

function RungEditor({ index, rung, onChange, onRemove }: { index: number; rung: LdRung; onChange: (r: LdRung) => void; onRemove: () => void }) {
  const { scheme, values } = rungToScheme(rung);
  const setBlocks = (blocks: LdContact[][][]) => onChange({ ...rung, blocks });
  const setContact = (b: number, br: number, c: number, patch: Partial<LdContact>) =>
    setBlocks(rung.blocks.map((block, i) => (i !== b ? block : block.map((branch, j) => (j !== br ? branch : branch.map((x, k) => (k === c ? { ...x, ...patch } : x)))))));
  const coil = rung.coil;
  const setCoil = (patch: Partial<LdCoil>) => onChange({ ...rung, coil: { ...coil, ...patch } });

  return (
    <div className="grid gap-3 rounded-xl border p-3" data-testid="ld-rung">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">Ступень {index + 1}</span>
        <MiniInput
          className="flex-1 font-sans"
          placeholder="комментарий"
          aria-label="Комментарий ступени"
          value={rung.comment ?? ""}
          onChange={(e) => onChange({ ...rung, comment: e.target.value })}
        />
        <RemoveButton label={`Удалить ступень ${index + 1}`} onClick={onRemove} />
      </div>
      <SchemeView scheme={scheme} values={values} label={`Ступень ${index + 1}`} />
      <div className="flex flex-wrap items-start gap-2">
        {rung.blocks.map((block, b) => (
          <div key={b} className="grid gap-1.5 rounded-lg border border-dashed p-2">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              Блок {b + 1} {block.length > 1 && "· ветви параллельно"}
              <RemoveButton label={`Удалить блок ${b + 1}`} onClick={() => setBlocks(rung.blocks.filter((_, i) => i !== b))} />
            </div>
            {block.map((branch, br) => (
              <div key={br} className="flex flex-wrap items-center gap-1 rounded-md bg-muted/40 p-1">
                {branch.map((contact, c) => (
                  <span key={c} className="flex items-center gap-0.5">
                    <MiniInput className="w-24" list="ld-names" aria-label="Переменная контакта" value={contact.var} onChange={(e) => setContact(b, br, c, { var: e.target.value })} />
                    <MiniSelect aria-label="Тип контакта" value={contact.kind} onChange={(e) => setContact(b, br, c, { kind: e.target.value as LdContact["kind"] })}>
                      {Object.entries(CONTACT_LABEL).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </MiniSelect>
                    <RemoveButton
                      label="Удалить контакт"
                      onClick={() => setBlocks(rung.blocks.map((bl, i) => (i !== b ? bl : bl.map((brn, j) => (j !== br ? brn : brn.filter((_, k) => k !== c))).filter((brn) => brn.length > 0))).filter((bl) => bl.length > 0))}
                    />
                  </span>
                ))}
                <MiniButton
                  aria-label="Добавить контакт последовательно"
                  onClick={() => setBlocks(rung.blocks.map((bl, i) => (i !== b ? bl : bl.map((brn, j) => (j !== br ? brn : [...brn, { var: "", kind: "no" }])))))}
                >
                  <Plus aria-hidden /> И
                </MiniButton>
              </div>
            ))}
            <MiniButton
              aria-label="Добавить параллельную ветвь"
              onClick={() => setBlocks(rung.blocks.map((bl, i) => (i !== b ? bl : [...bl, [{ var: "", kind: "no" }]])))}
            >
              <Plus aria-hidden /> ИЛИ (ветвь)
            </MiniButton>
          </div>
        ))}
        <MiniButton className="self-center" onClick={() => setBlocks([...rung.blocks, [[{ var: "", kind: "no" }]]])}>
          <Plus aria-hidden /> Блок
        </MiniButton>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="font-medium">Выход:</span>
        <MiniSelect aria-label="Тип катушки" value={coil.kind} onChange={(e) => setCoil({ kind: e.target.value as LdCoil["kind"] })}>
          {Object.entries(COIL_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </MiniSelect>
        <MiniInput
          className="w-28"
          list="ld-names"
          aria-label={["ton", "tof", "tp", "ctu"].includes(coil.kind) ? "Имя экземпляра" : "Переменная катушки"}
          placeholder={["ton", "tof", "tp", "ctu"].includes(coil.kind) ? "имя, напр. T1" : "переменная"}
          value={coil.var}
          onChange={(e) => setCoil({ var: e.target.value })}
        />
        {["ton", "tof", "tp"].includes(coil.kind) && (
          <MiniInput className="w-24" aria-label="Время PT" value={coil.pt ?? "T#1s"} onChange={(e) => setCoil({ pt: e.target.value })} />
        )}
        {coil.kind === "ctu" && (
          <>
            <MiniInput className="w-16" aria-label="Уставка PV" value={coil.pv ?? "10"} onChange={(e) => setCoil({ pv: e.target.value })} />
            <MiniInput className="w-24" list="ld-names" aria-label="Сброс R" placeholder="сброс" value={coil.reset ?? ""} onChange={(e) => setCoil({ reset: e.target.value || undefined })} />
          </>
        )}
      </div>
    </div>
  );
}
