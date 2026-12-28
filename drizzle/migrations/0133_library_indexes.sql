create index library_access_document_idx on public.library_access (tenant_id, document_id);
create index library_acknowledgements_revision_idx on public.library_acknowledgements (tenant_id, revision_id);
create index library_distribution_document_idx on public.library_distribution (tenant_id, document_id);
create index library_revisions_document_idx on public.library_revisions (tenant_id, document_id);