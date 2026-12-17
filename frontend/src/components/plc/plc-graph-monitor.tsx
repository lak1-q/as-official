import type { FbdModel, LdModel, PlcLanguage, PlcModel, SfcModel } from "@/lib/plc";
import { LdCanvas } from "./ld-canvas";
import { FbdDiagram } from "./fbd-editor";
import { SfcDiagram } from "./sfc-editor";
import { valueText } from "./plc-ide-parts";

const noop = () => {};

export function PlcGraphMonitor({ language, model, values }: { language: PlcLanguage; model: PlcModel; values: Record<string, unknown> }) {
  return <div className="plc-graph-monitor" aria-label={`Мониторинг ${language}`}>
    <div className="plc-monitor-legend"><i /> TRUE / активный шаг <span>Значения на конец выбранного цикла</span></div>
    {language === "LD" ? <LdCanvas model={model as LdModel} selected={{ rung: -1, kind: "network" }} onSelect={noop} onEdit={noop} onRename={noop} onCancelEdit={noop} onContextMenu={noop} onMove={noop} zoom={1} monitorValues={values} />
      : language === "FBD" ? (model as FbdModel).networks.map((net, i) => <section className="plc-fbd-monitor-network" key={net.id ?? i}><div><span>{String(i + 1).padStart(4, "0")}</span><strong>{net.target}</strong><output>{valueText(values[net.target.toLowerCase()])}</output></div><FbdDiagram target={net.target} expr={net.expr} /></section>)
      : <SfcDiagram model={model as SfcModel} values={values} />}
  </div>;
}
