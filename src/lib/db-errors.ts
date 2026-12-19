/** Turns database/auth errors into plain British English. Database guards raise "CODE: message". */
const FRIENDLY: Record<string, string> = {
  INVALID_PO_DOCUMENT: "That PO document is not a stored version in this project's enabled modules.",
  INVALID_READINESS_SETTINGS: "Those readiness requirements could not be saved.",
  SELF_CHANGE: "You can't change your own role, access or status. Ask another Owner/Admin.",
  LAST_OWNER: "A business must keep at least one active Owner/Admin.",
  ALREADY_MEMBER: "That person already has access to this business.",
  NOT_AUTHORISED: "You don't have permission to do that.",
  RATE_INCOMPLETE: "Fill in the start date, every amount and the productive hours. Enter 0 where there is no cost.",
  RATE_NEGATIVE: "Amounts can't be negative.",
  RATE_HOURS: "Annual productive hours must be more than 0.",
  RATE_NOTE: "Keep the note to 500 characters.",
  RATE_DUPLICATE: "This person already has a rate starting on that date. Correct that one, or choose another date.",
  RATE_NOT_FOUND: "That rate no longer exists. Refresh the page.",
  RATE_HISTORY_LOCKED: "Rate history can't be changed.",
  INVOICE_TIME_OFF: "Timesheets is switched off, so there is no approved time to draft.",
  INVOICE_NO_CLIENT: "This project has no client. Add the client on the project first.",
  INVOICE_RATE_MISSING: "Some hours have no charge rate. Set the rate in Rates and costs, or enter one for this draft.",
  INVOICE_NOTHING: "There are no approved chargeable hours left to draft for these dates.",
  INVOICE_DUPLICATE: "Some of these hours are already on another draft. Check the preview again.",
  INVOICE_DATES: "The due date must be on or after the invoice date.",
  INVOICE_TEXT: "Keep the reference to 120 characters and notes to 500.",
  INVOICE_OVERRIDE: "Each changed rate must be 0 or more.",
  INVOICE_REASON: "Say why this draft is being voided.",
  INVOICE_NOT_FOUND: "That draft no longer exists. Refresh the page.",
  INVOICE_LINES_LOCKED: "Draft lines are a frozen copy and can't be changed.",
  EXPORT_NOT_REVIEWED: "Only a reviewed draft that hasn't been voided can be exported. Refresh the page.",
  EXPORT_TEXT: "Check the Xero contact name, invoice number, account code and tax type. They can't contain line breaks or start with =, +, - or @.",
  EXPORT_NUMBER_INTERNAL: "Use the Xero invoice number, not the internal draft reference.",
  EXPORT_NUMBER_USED: "That Xero invoice number was already used for another draft. Use the next unused number from Xero.",
  EXPORT_MISMATCH: "The file didn't add up to the draft, so nothing was exported. Refresh the page and check it again.",
  EXPORT_REPEAT: "This draft has already been exported. Tick the box to confirm before exporting it again.",
  EXPORT_HISTORY_LOCKED: "Export records can't be changed.",
  CASH_TEXT: "Check the text: the invoice number is needed (up to 50 characters, not starting with =, +, - or @) and notes have a length limit.",
  CASH_DATE: "Check the date. Issue, receipt and payment dates can't be in the future, and a due date can't be before the issue date.",
  CASH_AMOUNT: "Enter the amount in pounds and pence, above 0.",
  CASH_CLIENT: "Choose a client of this business.",
  CASH_NUMBER_USED: "That invoice number is already recorded.",
  CASH_DRAFT_NOT_REVIEWED: "Only a reviewed draft that hasn't been voided can be linked. Refresh the page.",
  CASH_DRAFT_CLIENT: "That draft is for a different client.",
  CASH_DRAFT_LINKED: "That draft is already recorded as an issued invoice.",
  CASH_OVER: "That is more than is outstanding on this invoice.",
  CASH_NOT_FOUND: "That record no longer exists. Refresh the page.",
  CASH_CANCELLED: "That invoice record was cancelled.",
  CASH_REVERSED: "That receipt has already been reversed.",
  CASH_REASON: "Say why, in a few words.",
  CASH_HAS_RECEIPTS: "Reverse the receipts on this invoice before cancelling it.",
  CASH_OUTFLOW_LOCKED: "Only a planned outflow can be changed. Withdraw the payment first.",
  CASH_HISTORY_LOCKED: "Cash records are kept as recorded and can't be changed.",
  CASH_NUMBER_IN_XERO: "That invoice number is already counted in the forecast from Xero. Remove the Xero balance from the forecast first if you want to record it by hand.",
  XERO_CASH_CHOICE: "Choose between 1 and 200 invoices.",
  XERO_CASH_COPY_CHANGED: "The Xero copy changed or the connection is no longer live. Refresh the page and choose again.",
  XERO_CASH_STALE: "The Xero copy is older than 24 hours. Refresh from Xero, then choose again.",
  XERO_CASH_NOT_FOUND: "That invoice is no longer in the Xero copy. Refresh the page.",
  XERO_CASH_NOT_OWED: "Nothing is outstanding on that invoice in Xero, so it can't be added to the forecast.",
  XERO_CASH_SELECTED: "That invoice is already in the forecast.",
  XERO_CASH_RECORDED_BY_HAND: "An invoice with that number is already recorded by hand, so it is counted there and not twice.",
  CASH_REQUEST: "That couldn't be saved. Refresh the page and try again.",
  DRAFT_ISSUED: "This draft is recorded as an issued invoice in Cash flow and payments, so it can't be voided or sent back to draft. Cancel that invoice record first if it was entered by mistake.",
  STALE_PREVIEW: "The approved hours or rates changed since this preview. It has been refreshed; check it and confirm again.",
  COST_NEGATIVE: "Amounts can't be negative.",
  COST_TOO_LARGE: "That amount is too large.",
  COST_NOTE: "Keep the note to 500 characters.",
  COST_HISTORY_LOCKED: "Monthly cost history can't be changed.",
  BAD_MONTH: "Choose a month.",
  MANAGER_INACTIVE: "Choose an active person in this business as the line manager.",
  MANAGER_LOOP: "These two people can't be each other's line manager.",
  MANAGER_SELF: "A person can't be their own line manager.",
  INVALID_EMAIL: "Enter a valid email address.",
  PLATFORM_ONLY: "Only a platform administrator can do that.",
  MODULE_DEPENDENCY_DISABLED: "Switch on the modules this one depends on first.",
  MODULE_HAS_DEPENDANTS: "Switch off the modules that depend on this one first.",
  PATTERN_REWRITES_HISTORY:
    "That date is in the past and this person already has work booked after it. Choose today or a later date.",
  ADMIN_ONLY: "Only an Owner/Admin can link or unlink a login.",
  NOT_A_MEMBER: "That login isn't a member of this business.",
  PROJECT_HAS_FUTURE_ALLOCATIONS: "This project still has work booked from today onwards. Move or remove that work first.",
  CLIENT_INACTIVE: "That client is inactive. Reactivate them or choose another client.",
  IMMUTABLE: "Project references never change.",
  CROSS_TENANT_REFERENCE: "That record belongs to another business.",
  EMPLOYEE_INACTIVE: "That person is inactive and can't be given new work.",
  PROJECT_NOT_ALLOCATABLE: "Only Active or On Hold projects can have work booked.",
  MODULE_NOT_AVAILABLE: "That module isn't switched on for this business. Ask your platform administrator.",
  NOT_PROJECT_MODULE: "That isn't a project module.",
  TEMPLATE_NOT_FOUND: "That template no longer exists or has been switched off.",
  BAD_FOLDER_PATH: "Folder paths need a name at every level, separated by /, up to 6 levels.",
  MODULE_NOT_ACTIVE: "That module is switched off for this project, so nothing new can be added.",
  BAD_FILE_PATH: "The upload didn't match this project. Please try again.",
  UPLOAD_MISSING: "The file didn't finish uploading. Use Retry.",
  FOLDER_NOT_IN_PROJECT: "That folder belongs to a different project.",
  FILE_VERSION_DIRECT: "Versions can only be added by uploading a file.",
  FILE_IMMUTABLE_FIELDS: "A file can't be moved to another project or module.",
  NOT_A_DRAWING: "That entry isn't a drawing.",
  REVISION_OUT_OF_SEQUENCE: "That revision doesn't follow this project's revision sequence.",
  REVISION_NOT_LATER: "A new revision must come after the latest one received.",
  BAD_DECISION: "Choose accept, amend or reject.",
  AMENDMENT_REQUIRED: "Write the amended wording before saving.",
  CHANGE_NOT_DRAFT: "That change is no longer a draft, so its findings can't be changed.",
  CHANGE_MODULE_OFF: "Change control must be switched on for this project before findings can be accepted.",
  NOT_ALLOWED: "You don't have permission to do that.",
  BASELINE_LOCKED: "Baselines can only be changed with Re-baseline, so the earlier one is kept.",
  REASON_REQUIRED: "Give a reason for re-baselining.",
  BASELINE_UNCHANGED: "That is already the baseline date.",
  BASELINE_REQUIRED: "Choose a baseline date.",
  ACTUAL_IN_FUTURE: "An actual date can't be later than today.",
  MODULE_OFF: "That module is switched off for this project.",
  STALE_EDIT: "Someone else changed this report. Refresh the page and try again.",
  DUPLICATE_ISSUE: "Nothing has changed since the last issue, so it wasn't issued again.",
  BAD_STATUS: "That status isn't available for this register.",
  RESPONSE_REQUIRED: "Record the response before marking the RFI responded or closed.",
  PROGRAMME_FILE_REQUIRED: "Upload the programme file before making it current.",
  RESULT_REQUIRED: "Record the inspection result before marking it passed or failed.",
  SUPPLIER_REQUIRED: "Record the selected supplier before awarding or ordering.",
  ORDER_NEEDS_AWARD: "A package must be awarded before it is marked ordered.",
  FILE_REQUIRED: "Upload the document before submitting, accepting or approving.",
  FILE_LOCKED: "This document has been accepted or approved, so its file can't be replaced. Add a new record instead.",
  ADMIN_ONLY_STATUS: "Only a project admin can close, reopen, accept, approve, award, cancel or supersede this.",
  STALE_RECORD: "Someone else changed this record. Refresh the page and try again.",
  HR_NOT_LINKED: "Your login isn't linked to an active person record, so this isn't available to you yet.",
  HR_IMMUTABLE: "That record belongs to one person and can't be moved.",
  NOT_LINKED: "Your login isn't linked to a person record yet, so time can't be recorded.",
  BAD_WEEK: "Timesheet weeks start on a Monday.",
  TIMESHEET_LOCKED: "This timesheet has been submitted or approved, so it can't be changed.",
  BAD_TRANSITION: "That step isn't available for this timesheet.",
  DATE_OUTSIDE_WEEK: "Every line needs a date in this week.",
  PLANNED_LINE_FIXED: "Planned work keeps its project and date. Add another line instead.",
  PLANNED_LINE_KEPT: "Planned work stays on the timesheet. Set its hours to 0 instead of removing it.",
  DAY_OVER_24: "A day can't hold more than 24 hours.",
  BAD_HOURS: "Hours must be between 0 and 24, with at most two decimal places.",
  BAD_LINE: "Choose a type, and a project or category, for every line.",
  BAD_LINES: "That timesheet has too many lines to save.",
  PROJECT_NOT_BOOKABLE: "Time can't be recorded on Draft or Archived projects.",
  PROJECT_NOT_YOURS: "You can only record time on projects you're planned on. Ask a manager to add you to the plan.",
  EMPTY_TIMESHEET: "Record some hours before submitting.",
  NARRATIVE_REQUIRED: "Add a client narrative to every chargeable line with hours.",
  NOT_SUBMITTED: "That timesheet is no longer awaiting approval. Refresh the page.",
  RETURN_REASON_REQUIRED: "Say what needs changing before returning the timesheet.",
  REASON_TOO_LONG: "Keep the reason under 2,000 characters.",
  SELF_APPROVAL_NOT_ALLOWED: "Another Owner/Admin must approve your time.",
  SELF_APPROVAL_CONFIRM: "Confirm that you're approving your own time and give a reason.",
  BAD_TIMESHEET_DECISION: "Choose approve or return.",
  BAD_RANGE: "Choose a start date on or before the end date, up to a year apart.",
  DATE_CLOSED: "The business is closed on that date, so new work can't be booked on it. Work already booked there has been kept.",
  PERSON_UNAVAILABLE: "That person isn't available on that date, so new work can't be booked on it.",
  CALENDAR_BAD_REGION: "Choose England and Wales, Scotland or Northern Ireland.",
  CALENDAR_BAD_LIST: "The bank holiday list wasn't in the expected form, so nothing was changed.",
  CALENDAR_STALE_LIST: "The bank holiday list has no dates from today onwards, so nothing was changed.",
  CALENDAR_NAME: "Give the shutdown a name of up to 120 characters.",
  CALENDAR_BAD_DATES: "Choose a first and last day, up to 61 days apart.",
  CALENDAR_DUPLICATE: "There is already a shutdown for exactly those dates.",
  CALENDAR_NOT_FOUND: "That shutdown no longer exists. Refresh the page.",
  LEAVE_NOTHING_TO_RECONCILE: "That request has no hours on a closure day any more.",
  LEAVE_ALL_CLOSED: "Every day of that request is now a closure day. Cancel or withdraw it instead.",
  LEAVE_NOT_OPEN: "Only pending or booked leave can be reconciled.",
  ADJUSTMENT_LOCKED: "Budget adjustments can't be changed or removed. Add a reversing adjustment instead.",
};

export function friendlyError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : String(error);
  const code = /^([A-Z_]+):\s*(.*)$/s.exec(message);
  if (code) return FRIENDLY[code[1]!] ?? code[2]!;
  if (/^[A-Z_]+$/.test(message.trim()) && FRIENDLY[message.trim()]) return FRIENDLY[message.trim()]!;
  if (/row-level security/.test(message)) return "You don't have permission to do that.";
  if (/performance_reviews_tenant_id_employee_id_review_year_revie/.test(message)) return "There is already a review for that quarter.";
  if (/training_records_check/.test(message)) return "A completed item needs its completion date, and an expiry date can't be before it.";
  if (/check_ins_check/.test(message)) return "Record the date the check-in was held.";
  if (/project_records_drawing_number_idx/.test(message)) return "That drawing number is already in the register.";
  if (/project_templates_name_idx/.test(message)) return "A template with that name already exists.";
  if (/project_team_project_id_employee_id_key/.test(message)) return "That person is already on the project team.";
  if (/clients_tenant_name_idx/.test(message)) return "A client with that name already exists.";
  if (/projects_planned_finish_date_check|planned_finish_date >= start_date/.test(message)) return "The planned finish date can't be before the start date.";
  if (/violates foreign key constraint/.test(message)) return "That choice isn't available in this business.";
  if (/employees_tenant_email_idx/.test(message)) return "Another person in this business already uses that email.";
  if (/employees_tenant_id_user_id_key/.test(message)) return "That login is already linked to another person.";
  if (/working_patterns_tenant_id_employee_id_effective_from/.test(message)) return "There is already a pattern starting on that date.";
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/rate limit/i.test(message)) return "Too many attempts. Wait a few minutes and try again.";
  if (/pwned|leaked|known to be weak|weak password/i.test(message))
    return "That password has appeared in a data breach. Choose a different one.";
  if (/failed to fetch|network/i.test(message)) return "We couldn't reach the server. Check your connection and try again.";
  return message || "Something went wrong. Please try again.";
}

export class StaleRecordError extends Error {
  constructor() {
    super("STALE_RECORD: changed by someone else");
  }
}
