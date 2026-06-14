# AI Usage Log - Shared Expenses App

This document logs the AI tools used during this development session, key prompts, and three concrete cases of AI errors, detailing how they were caught and corrected.

---

## 1. AI Tools & Models Used

*   **Primary AI Assistant:** Antigravity (Gemini 3.5 Flash)
*   **Editor Environment:** Terminal-sandboxed VS Code integration (Antigravity Agent Platform)

---

## 2. Key Prompts

The development process was driven by the following key prompts:
1.  *Initial Request:* Read the PDF guidelines and images of the spreadsheet to extract context, find the CSV file, analyze the requirements, and build a planning document.
2.  *Stack Alignment:* "do it make with mear stack" -> Prompted to align the tech stack to React, Express, Node.js, and a relational SQLite database to satisfy the relational DB constraint.
3.  *Verification Prompt:* "make it" -> Initiated project folder structure creation, package installations, backend setup, anomaly detection logic, React single-page dashboard creation, and verification testing.

---

## 3. Concrete Cases of AI Errors & Corrections

Below are three specific instances where the AI generated an error or incorrect code/parameters, how it was identified, and the steps taken to fix it.

### Case 1: Artifact Metadata Parameter Violation
*   **The Error:** While trying to create `/backend/package.json`, the AI included the `ArtifactMetadata` block in the `write_to_file` call parameters.
*   **How it was caught:** The agent platform rejected the tool call with the error message: `package.json is not a valid artifact path; artifacts must be in C:\Users\hp\.gemini\antigravity\brain\<conv-id>`.
*   **What was changed:** The AI realized that `ArtifactMetadata` is reserved solely for documentation artifacts stored in the system's brain folder. For standard project workspace files, the `ArtifactMetadata` block must be omitted. The AI re-ran the tool call without the metadata block, which completed successfully.

### Case 2: Missing Import in Verification Script
*   **The Error:** The AI wrote `/backend/verify_balances.js` to run the ingestion simulation but forgot to import the `parseDate` helper function from `./importer.js`, even though the script made direct calls to it.
*   **How it was caught:** Running the script `node verify_balances.js` resulted in a crash: `ReferenceError: parseDate is not defined`.
*   **What was changed:** The AI immediately opened `verify_balances.js` and modified the import header from `import { parseCSV, scanForAnomalies } from './importer.js';` to `import { parseCSV, scanForAnomalies, parseDate } from './importer.js';`. Running the command again executed successfully.

### Case 3: Invalid Working Directory (Cwd) for Vite Initializer
*   **The Error:** The AI attempted to run `npx -y create-vite@latest ./ --template react --no-interactive` with a working directory (`Cwd`) of `shared-expenses-app/frontend` before the folder was created on disk.
*   **How it was caught:** The command executor returned a step execution error: `cascade step: CORTEX_STEP_TYPE_RUN_COMMAND: The directory name is invalid`.
*   **What was changed:** The AI corrected its workflow by first running a PowerShell creation command `New-Item -ItemType Directory -Path frontend` from the `shared-expenses-app` directory, and then running the Vite command inside it once the directory exists.
