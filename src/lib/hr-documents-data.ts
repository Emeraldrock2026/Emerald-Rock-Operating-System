import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { HR_DOCUMENT_BUCKET, parseMyDocuments, parseRegister, type HrDocKind, type HrRegister, type MyHrDocument } from "@/lib/domain/hr-documents";

/**
 * Documents & policies reads and writes. The database decides who may see, open, issue and acknowledge; nothing here is logged.
 * A person's own list sits under ["tenant", tenantId, "space", employeeId, …] so My Space saves refresh it.
 */
export const hrRegisterKey = (tenantId: string) => ["tenant", tenantId, "hr-documents"] as const;
export const hrRegisterQuery = (tenantId: string) => queryOptions({
  queryKey: hrRegisterKey(tenantId),
  queryFn: async (): Promise<HrRegister> => {
    const { data, error } = await supabase.rpc("hr_document_register", { _tenant: tenantId });
    if (error) throw error;
    return parseRegister(data);
  },
});

export const myHrDocumentsQuery = (tenantId: string, employeeId: string) => queryOptions({
  queryKey: ["tenant", tenantId, "space", employeeId, "hr-documents"],
  queryFn: async (): Promise<MyHrDocument[]> => {
    const { data, error } = await supabase.rpc("employee_hr_documents", { _tenant: tenantId, _employee: employeeId });
    if (error) throw error;
    return parseMyDocuments(data);
  },
});

const sent = (r: { error: unknown }) => { if (r.error) throw r.error; };

export const hrDocumentPath = (tenantId: string, documentId: string, versionId: string) => `${tenantId}/${documentId}/${versionId}.pdf`;

export interface IssueArgs {
  tenantId: string; requestId: string; documentId: string; versionId: string; kind: HrDocKind; title: string; versionLabel: string;
  file: File | null; storedContractId: string | null; acknowledgeBy: string | null; reviewOn: string | null; recipients: string[]; expectedVersions: number;
}
/** Uploads the PDF (policies and handbooks) to private storage, then issues the version. A contract reuses the stored contract. */
export async function issueHrDocument(a: IssueArgs, uploaded: { done: boolean }) {
  if (a.file && !uploaded.done) {
    const up = await supabase.storage.from(HR_DOCUMENT_BUCKET).upload(hrDocumentPath(a.tenantId, a.documentId, a.versionId), a.file, { contentType: "application/pdf", upsert: false });
    if (up.error) throw new Error("The file couldn't be uploaded. Check it is a PDF of 10 MB or less and that you are an Owner/Admin.");
    uploaded.done = true;
  }
  sent(await supabase.rpc("issue_hr_document", {
    _tenant: a.tenantId, _request: a.requestId, _document: a.documentId, _version: a.versionId, _kind: a.kind, _title: a.title, _version_label: a.versionLabel,
    _file_name: a.file?.name ?? "", _employee_document: a.storedContractId, _acknowledge_by: a.acknowledgeBy, _review_on: a.reviewOn, _recipients: a.recipients, _expected_versions: a.expectedVersions,
  } as never));
}
export const addHrDocumentRecipients = async (tenantId: string, versionId: string, recipients: string[]) =>
  sent(await supabase.rpc("add_hr_document_recipients", { _tenant: tenantId, _version: versionId, _recipients: recipients }));
export const acknowledgeHrDocument = async (tenantId: string, assignmentId: string, versionId: string) =>
  sent(await supabase.rpc("acknowledge_hr_document", { _tenant: tenantId, _assignment: assignmentId, _version: versionId }));
