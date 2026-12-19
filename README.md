# IanGuide

**Project owner and presenter** · Ishwor Kunwor

For **Showcase 1**, I worked on IanGuide, a local repair assistant for 3D printers, graphics cards, corded leaf blowers, and wooden dining chairs. You can upload a JPEG, PNG, or WebP or choose an example photo. Ask a question and IanGuide will look for a relevant manual page. If the photo or question is unclear, it will ask for more detail.

## Submission status and authorship

- I used AI to help with coding, debugging, and preparing the reference manuals.
- The app uses local copies of the reference photos. [Photo credits](PHOTO-CREDITS.md) lists the original sources.
- The course endpoint passed [live checks against the supplied response schema](evidence/schema-live.json).

## Start this Desktop copy

Press **F5** in VS Code and choose **Run IanGuide**. The launcher starts both the app and its bundled local Ollama runtime. Wait for the startup message, then open the app. [IanGuide](http://127.0.0.1:4174)

To start without VS Code, open PowerShell in this project folder and run:

~~~powershell
.\.runtime\node.exe .\start-local.mjs
~~~

The models are already cached in this Desktop copy. Keep the launching window open during the demo. Photo analysis, manual lookup, and cited PDFs work offline with the bundled runtime. External manufacturer links require internet access.

## Run from the submission ZIP

Extract the ZIP and open the `IanGuide` folder. The archive includes the code, photos, manuals, and evidence. The bundled Windows runtime and cached models are part of the Desktop copy.

With Node.js 20 or later and Ollama installed, prepare the models on the computer where you will run the demo:

~~~powershell
ollama pull qwen2.5vl:3b
ollama pull nomic-embed-text
~~~

Keep Ollama running locally on its default port, then start IanGuide in the extracted folder:

~~~powershell
$env:PORT = "4174"
node server.mjs
~~~

Open [IanGuide](http://127.0.0.1:4174). Once the models are downloaded, you can disconnect the network. Use `node` in place of `.\.runtime\node.exe` in the evaluation and test commands below.

## Run the showcase cases

While the server is running, open a second terminal in the project folder:

~~~powershell
$env:PORT = "4174"
.\.runtime\node.exe scripts/evaluate.mjs
~~~

The evaluator sends all nine photos through the live API and saves the actual responses to evaluation.json. It checks the expected manual and page, quoted guidance and its citations, and the no-source uncertainty case. Review the actual guidance and citation excerpts before presenting.

In the browser, pick a case under **Example photos** and type your own question, or choose **Use sample question** to load the evaluation prompt. The repair result leads with a short answer and shows any relevant safety note. Use **Open PDF to page** to check the citation, **Read manual excerpt** to view the quoted passage, and **Pipeline diagnostics** to inspect the model and retrieval trace. Present one successful case and the unknown-object case. Show the full evaluation results for all nine. A real-model run is required to report showcase accuracy. The automated pipeline tests use model fixtures and can run before Ollama is set up:

~~~powershell
.\.runtime\node.exe --test scripts/pipeline.test.mjs
~~~

### Showcase rehearsal

The offline rehearsal on the presentation computer passed for **3D printer — Print peeling off the bed**. With the network disconnected, IanGuide cited the Desktop FDM Printer manual, page 3.

1. Disconnect the network after installing the models. Keep the local Ollama and IanGuide processes running.
2. Run all nine cases and record the models, hardware, and results. For each of the eight supported cases, open the cited PDF page and check that it actually supports the returned guidance. Record failures and reruns in your report.
3. In the browser, submit a supported case and open its citation and diagnostics. Then submit **Rubber duck** and show the question with no citation. Explain that an unknown device stops before retrieval, while weak evidence in a known manual can trigger one refined search. Use the trace to identify which branch actually ran.

### Evaluation evidence

The final local-model evaluation passed all nine showcase cases. The eight supported photos cited the expected manual pages, and the rubber duck produced a clarification without sources. [Final submission evaluation](evidence/submission-live.json)

## Dataset and expected evidence

The dataset contains four illustrated troubleshooting PDFs of 12–15 pages, eight real photo–inquiry pairs sourced online, and a real out-of-corpus photo. The manuals use illustrations from original guides and reproduce selected source pages. The eight showcase photographs are used as test inputs. [Source inventory](manual-sources/README.md) · [Photo credits](PHOTO-CREDITS.md)

A supported repair result links to the cited page in the matching manual. The PDFs are stored in the server-side `manuals/` folder. The original source PDFs are available in the repository under `manual-sources/`.

- [Desktop FDM Printer Repair Manual](manuals/desktop-fdm-printer-repair-manual.pdf)
- [Desktop Graphics Card Repair Manual](manuals/desktop-graphics-card-repair-manual.pdf)
- [Corded Leaf Blower Repair Manual](manuals/corded-leaf-blower-repair-manual.pdf)
- [Wooden Dining Chair Repair Manual](manuals/wooden-dining-chair-repair-manual.pdf)

The app cites the illustrated troubleshooting pages and searches their matching records in `manuals.json`. The appended original pages are model-specific reading material. If you edit the records, regenerate the matching PDFs with `python scripts/build-manuals.py` (requires ReportLab and pypdf).

Each manual now covers six faults. Additional sections cover layer shifting, stringing and under-extrusion for printers, display and fan issues for graphics cards, suction, interlocks and cable damage for blowers, and rung, brace, and leg damage for chairs. These sections answer questions outside the eight showcase examples when the photo establishes the device and the question supplies a supported symptom.

For example, select **3D printer — Print peeling off the bed** and ask “The upper layers suddenly shifted sideways. What should I check?” IanGuide can identify the printer from the photo and cite **Layer shifting**, page 7, using the reported symptom. An unavailable part number or unsupported repair should instead result in a targeted clarification without a citation.

| Case | Expected manual | PDF page |
|---|---|---:|
| 3D printer — Tangled filament | Desktop FDM Printer | 2 |
| 3D printer — Print peeling off the bed | Desktop FDM Printer | 3 |
| Graphics card — Broken fan blade | Desktop Graphics Card | 2 |
| Graphics card — Dust buildup | Desktop Graphics Card | 3 |
| Corded leaf blower — Debris around the fan | Corded Leaf Blower | 2 |
| Corded leaf blower — Detached blower tube | Corded Leaf Blower | 3 |
| Wooden dining chair — Loose leg | Wooden Dining Chair | 2 |
| Wooden dining chair — Split seat | Wooden Dining Chair | 3 |
| Rubber duck | Clarifying question | — |

## Pipeline

1. The local vision model receives the photo and candidate device types. The server validates the manual ID and requires high confidence. When the question names a different supported device, IanGuide inspects the photo a second time before searching. A confirmed mismatch or disagreement returns a clarifying question with no sources. The question can describe a symptom without changing which device the photo identifies.
2. Nomic embeds the selected manual's page records and the question with its visual context. Cosine similarity ranks only pages within that manual. Each indexed record preserves the corresponding PDF page and section.
3. A local text model checks whether a candidate directly supports the answer. If the evidence fails, it rewrites the reported symptom into manual search terms and searches the same manual once more. If the second search still cannot support a repair, IanGuide asks for device-specific details and returns no sources.
4. The model selects a supported page and the part of the guidance that answers the question, such as the cause, fix, next step, or safety advice. The browser displays a short answer based on that page. The course API returns the cited guidance fields as plain text.

For the split chair seat, asking what the issue is and how to fix it gives a short explanation and recommends taking the chair out of use until the seat can be assessed for repair or replacement. For the detached blower tube photo, a general repair question can trigger a closer look for separate tubes. A question about an unclear ?small fan? asks whether the user means the internal impeller or a tube shown beside the blower.

### Showcase questions about the pipeline

| Topic | Answer for the bundled runtime |
|---|---|
| Model size | Ollama reports **3,754,622,976 parameters** for `qwen2.5vl:3b` (about 3.8B, Q4_K_M). IanGuide uses this model for vision and text verification and requests a 4,096-token chat context. |
| Embedding size and text limit | Ollama reports **136,727,040 parameters** for `nomic-embed-text:latest` (about 137M, F16), with **768 dimensions** per embedding and a **2,048-token** model context. IanGuide embeds individual page records and disables silent truncation. |
| Reranking | Cosine similarity orders pages within the selected manual. A separate LLM call checks up to three eligible candidates and selects one page or rejects them all. IanGuide uses the same Qwen model for this check and has no dedicated reranker model. |
| Agentic behavior | A device conflict triggers one independent photo recheck. Weak evidence can trigger one query rewrite and another search within the same manual. The agent asks a clarifying question when device identity or evidence remains uncertain. |
| Unknown vs. ambiguous | A low-confidence photo may show a supported device poorly or an object outside the four manuals. The result says the photo could not be matched confidently and asks for a whole-device photo and model label. |

To demonstrate the device conflict, select **Corded leaf blower — Debris around the fan** and ask “How do I change this GPU fan?” Open **Pipeline diagnostics** to see the photo recheck. Then ask “What should I do about the debris here?” to show the normal repair path for the same image.

The [live rerun with photo rechecks enabled](evidence/photo-recheck-live.json) passed all nine showcase cases. In a separate live check, a blower photo paired with a GPU fan question triggered a second vision pass and returned clarification with no sources or retrieval. The same photo paired with a debris question cited blower page 2.

## HTTP interface

POST /api/v1/assist with Content-Type application/json. Send exactly these two keys.

~~~json
{
  "inquiry": "Can I snap this back on?",
  "image_base64": "<base64 JPEG, PNG, or WebP>"
}
~~~

The image can be raw base64 or an image data URL. HTTP 200 returns exactly status, answer, and sources. Answer is a plain-text string with inline citations for supported guidance, or a clarifying question. Each source has manual_id, page, section, and excerpt. The local UI uses /api/v1/assist/diagnostics for its additional trace data.

The supplied Itslearning definitions are in [schemas/](schemas/). Invalid requests and model failures return non-200 responses.
