import { SelectField } from "@/components/opportunities/parts";
import { optionLabel, SECTORS, SERVICES } from "@/lib/domain/project-numbering";

/** The sector and service that end a project reference. Both are fixed once the number is issued. */
export function CodeFields({ id, sector, service, onSector, onService, errors }: {
  id: string; sector: string; service: string; onSector: (v: string) => void; onService: (v: string) => void; errors?: { sector?: string | undefined; service?: string | undefined };
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField id={`${id}-sector`} label="Sector" value={sector} onChange={onSector} error={errors?.sector}>
        <option value="">Choose a sector</option>
        {SECTORS.map((c) => <option key={c.code} value={c.code}>{optionLabel(c)}</option>)}
      </SelectField>
      <SelectField id={`${id}-service`} label="Service" value={service} onChange={onService} error={errors?.service}>
        <option value="">Choose a service</option>
        {SERVICES.map((c) => <option key={c.code} value={c.code}>{optionLabel(c)}</option>)}
      </SelectField>
    </div>
  );
}

/** Shows the reference that would be issued. Showing it reserves nothing. */
export function ReferencePreview({ reference, fallback }: { reference: string | null; fallback: string }) {
  return (
    <p className="rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground" role="status">
      {reference ? <>Reference preview: <span className="font-mono font-semibold">{reference}</span>. The number is only taken when you save, so it can differ if someone else saves first.</> : fallback}
    </p>
  );
}
