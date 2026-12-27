/**
 * Permanent deletion of one business, as two steps the server runs in order:
 * 1. the database removes the business as the signed-in person, so it alone decides who may (platform administrators only,
 *    suspended businesses only, name typed exactly);
 * 2. only once that has succeeded, the stored files it left behind are removed with the privileged storage client.
 * The privileged side is never created when step 1 is refused.
 */
export interface DeleteBusinessPorts {
  /** Runs platform_delete_business as the caller. */
  remove(tenantId: string, confirm: string): Promise<{ data: unknown; error: { message: string } | null }>;
  privileged(): Promise<{
    /** Files of a business that no longer exists (platform_deleted_business_files); empty for one that does. */
    files(tenantId: string): Promise<{ data: { bucket: string; name: string }[] | null; error: { message: string } | null }>;
    removeFiles(bucket: string, names: string[]): Promise<{ error: { message: string } | null }>;
  }>;
}
export interface DeleteBusinessResult { rows: number; filesRemoved: number; filesLeft: number }

const BATCH = 100;

export async function deleteBusinessFlow(ports: DeleteBusinessPorts, input: { tenantId: string; confirm: string }): Promise<DeleteBusinessResult> {
  const removed = await ports.remove(input.tenantId, input.confirm);
  if (removed.error) throw new Error(removed.error.message);
  const rows = Number((removed.data as { rows?: unknown } | null)?.rows ?? 0);
  let filesRemoved = 0;
  let filesLeft = 0;
  try {
    const side = await ports.privileged();
    // The listing is capped per answer, so list and remove repeatedly until nothing is left or a pass removes nothing.
    for (let pass = 0; pass < 500; pass += 1) {
      const listed = await side.files(input.tenantId);
      if (listed.error) throw new Error("FILES");
      // Belt and braces: only paths inside this business's own folder are ever removed.
      const mine = (listed.data ?? []).filter((f) => f.name.startsWith(`${input.tenantId}/`));
      filesLeft = mine.length;
      if (!mine.length) break;
      const byBucket = new Map<string, string[]>();
      for (const f of mine) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.name]);
      let removedThisPass = 0;
      for (const [bucket, names] of byBucket) {
        for (let i = 0; i < names.length; i += BATCH) {
          const part = names.slice(i, i + BATCH);
          const r = await side.removeFiles(bucket, part);
          if (!r.error) removedThisPass += part.length;
        }
      }
      filesRemoved += removedThisPass;
      if (!removedThisPass) break;
    }
  } catch {
    // The business is already gone and its files can no longer be opened by anyone; report that some may remain rather than fail.
    filesLeft = -1;
  }
  return { rows, filesRemoved, filesLeft };
}
