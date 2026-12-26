# Programme integrity: optional MPXJ worker (not deployed)

`mpxj_normalise.py` and `requirements.txt` are preserved unchanged from the Emerald Rock Programme Integrity Checker v0.1 source package.
The worker converts Asta `.pp`, Microsoft Project `.mpp`, MSPDI XML and P6 PMXML into the normalised JSON the engine reads. It needs Java and Python, so it cannot run inside the Emerald Rock OS runtime.

Status: **not deployed, not runtime-tested against real PP, MPP or XML files.** The OS therefore refuses those file types with a plain message and performs no conversion of any kind.
Before it is ever offered in the OS it needs: an isolated worker with no outbound network, dependency pinning with hashes, validation against real files from each authoring tool, per-business job limits, and the persistence migration in `docs/programme-integrity/`.
