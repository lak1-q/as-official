import { CodeEditor } from "@/components/code/code-editor";
import type { LdModel, PlcError } from "@/lib/plc";
import { declarationHints, ldDeclarations } from "./ld-declarations";

export function LdDeclarationsEditor({ model, onChange, readOnly = false, errors = [], reveal }: {
  model: LdModel; onChange: (model: LdModel) => void; readOnly?: boolean;
  errors?: PlcError[]; reveal?: { line: number; col: number; nonce: number };
}) {
  return <div className="max-h-52 overflow-auto [&_[data-testid=code-editor]]:rounded-none [&_[data-testid=code-editor]]:border-0">
    <CodeEditor value={ldDeclarations(model)} language="st" label="Объявления LD" minHeight="6rem"
      readOnly={readOnly} errors={errors} reveal={reveal}
      onChange={(declarations) => onChange({ ...model, declarations, variables: declarationHints(declarations) })} />
  </div>;
}
