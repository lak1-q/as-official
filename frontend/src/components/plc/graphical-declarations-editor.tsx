import { CodeEditor } from "@/components/code/code-editor";
import type { PlcError, PlcModel } from "@/lib/plc";
import { declarationHints } from "./ld-declarations";
import { graphicalDeclarations, type GraphicalLanguage } from "./graphical-declarations";

export function GraphicalDeclarationsEditor<T extends PlcModel>({ language, model, onChange, readOnly = false, errors = [], reveal }: {
  language: GraphicalLanguage; model: T; onChange: (model: T) => void; readOnly?: boolean;
  errors?: PlcError[]; reveal?: { line: number; col: number; nonce: number };
}) {
  return <div className="max-h-52 overflow-auto [&_[data-testid=code-editor]]:rounded-none [&_[data-testid=code-editor]]:border-0">
    <CodeEditor value={graphicalDeclarations(language, model)} language="st" label={`Объявления ${language}`} minHeight="6rem"
      readOnly={readOnly} errors={errors} reveal={reveal}
      onChange={(declarations) => onChange({ ...model, declarations, variables: declarationHints(declarations), autoTypes: {} })} />
  </div>;
}
