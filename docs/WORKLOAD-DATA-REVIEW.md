# Workload UI and source review — 2026-11-11

The workload screen estimates a job on the cluster placed in the project. It does not execute the model. Model architecture, example execution conditions and measured performance have separate sources and meanings.

## Usability findings and changes

Observed in the Korean desktop UI at 1600 × 900, with the planning panel expanded:

| Priority | Evidence before the change | Change |
| --- | --- | --- |
| P1 | The first card introduced FLOPs, TP/PP/CP/DP/EP and benchmark calibration before a job could be selected. The job list began at approximately y=733. | Start with a plain definition, job selection and links to conditions, results and calibration. Keep formulas and attribution in an expandable explanation. |
| P1 | Optional reverse sizing and benchmark controls preceded the result for the current cluster. | Show the current simulation result before calibration and optional expansion sizing. |
| P1 | Templates combined sourced model specifications with example batch sizes, request rates and parallelism without a visible explanation of that distinction. | Explain template assumptions next to template selection and identify model specifications in the editor. |
| P2 | Custom selection retained the current model but did not disclose that behavior or open the hidden structural fields. Modified-field badges exposed internal field names. | Name the option “Custom model (keep current values)”, open the structure editor, add a direct edit button and translate changed-field names. Expose FFN widths and the growing KV-layer fraction for custom architectures. |
| P2 | Model source links and measurement rows did not show separate source-check and measurement dates. A fetch button could return a cached response for 15 minutes. | Show model-config check dates, benchmark rounds/dates, source-check dates, raw-row count and fetch time. Explicit refresh bypasses the server cache; a failed refresh preserves its last successful cache entry. |
| P2 | The small navigation rail depended on unfamiliar symbols; long platform names overflowed their workload summary tiles. | Use consistently drawn icons, names and short descriptions; offer a compact icon-and-name preference. Allow long platform names to wrap. |

The backend simulation equations are unchanged. Architecture edits can invalidate the applicability of a measurement; calibration warnings and explicit application remain in place.

## Model specifications

Retrieved 18 public official configs. Compared the common dimensions and available expert/head/FFN fields with the existing presets. These compared dimensions matched, so they were retained. `configRetrieved` records this source check, not the release date.

| Official config source | Models checked |
| --- | --- |
| [DeepSeek](https://huggingface.co/deepseek-ai) | V3, R1, V4 Pro, V4 Flash |
| [Moonshot](https://huggingface.co/moonshotai) | Kimi K2, K2.5, K3 |
| [Qwen](https://huggingface.co/Qwen) | Qwen3 235B-A22B, 30B-A3B, 32B; Qwen3.5 122B-A10B, 35B-A3B |
| [OpenAI](https://huggingface.co/openai) | gpt-oss-120b, gpt-oss-20b |
| [Z.ai](https://huggingface.co/zai-org) | GLM-4.5, GLM-5.2 |
| [MiniMax](https://huggingface.co/MiniMaxAI) | MiniMax-M3 |
| [Mistral](https://huggingface.co/mistralai) | Mixtral-8x22B |

Each preset retains its exact config URL. Config maximum-position capacity and the preset's context allowance are not interchangeable: the existing conservative context limits for DeepSeek V3/R1 and Qwen3 were preserved instead of automatically replacing them with larger config values. Parameter counts and analytical approximations are not all directly recoverable from a config.

The other six presets have a narrower recheck scope:

- [Meta's Llama 3.1 implementation](https://github.com/meta-llama/llama-models/blob/main/models/sku_list.py) confirms the listed layer, hidden, head, KV-head and vocabulary dimensions for 8B, 70B and 405B.
- [Google's Gemma implementation](https://github.com/google-deepmind/gemma/blob/main/gemma/gm/nn/_gemma.py) confirms the Gemma 3 27B layer/head/FFN dimensions and attention pattern.
- [Meta's Llama 4 model card](https://github.com/meta-llama/llama-models/blob/main/models/llama4/MODEL_CARD.md) confirms advertised total/active parameters, expert counts and context lengths for Scout/Maverick. Gated config bytes were unavailable; this does **not** revalidate every architecture field. Existing gated-source notes remain, and these six entries do not receive `configRetrieved`.

## Performance measurements

Re-read all 18 training run logs for the six existing MLPerf training entries. Their `run_start`/`run_stop` intervals matched the stored `runsSec`. Re-read the official result summaries for the four existing MLPerf inference entries; the selected scenario values matched. Scores and rounds stay unchanged; their source-check dates are updated.

The [Llama 3 paper, Table 4](https://arxiv.org/pdf/2407.21783) still supports the stored 430 TFLOP/s/GPU and 43% BF16 MFU at 8,192 GPUs. The AMD Grok-2 vendor reference entry was **not revalidated**: the linked public [MI3XX reference site](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html) is available, but it does not reproduce the exact RF-72513 page containing the measurement. That entry retains its old retrieval date and vendor-claim classification.

Queried the existing [InferenceX public API](https://inferencex.semianalysis.com/) mappings:

| Public model | Raw rows retrieved | Latest row date in that response |
| --- | ---: | --- |
| DeepSeek-R1-0528 | 1,333 | 2026-11-05 |
| DeepSeek-V4-Pro | 935 | 2026-10-29 |
| GLM-5.2 | 145 | 2026-11-08 |
| Kimi-K2.5 | 381 | 2026-08-22 |
| Kimi-K3 | 114 | 2026-10-27 |
| MiniMax-M3 | 1,247 | 2026-10-27 |
| gpt-oss-120b | 439 | 2026-08-22 |
| Total | 4,694 | |

These dates describe the returned rows, not the age of every model/hardware/recipe combination. Refreshing a source does not create a new measurement.

The three bundled R1 reference points still maximize API `tput_per_gpu` among the existing matching conditions: single-turn, ISL8192, OSL1024, the named hardware/precision and median interactivity ≥50 tok/s/user. Their historical dates are unchanged. Updated their rounded metrics to source precision, added physical GPU counts and P/D configurations, and made the primary displayed metric explicitly **output tokens/s per decode GPU**. The API total metric is retained separately and has its own denominator; it must not be multiplied by the physical P+D GPU count to infer system output.

| Public API row | Measurement date | Physical GPUs (prefill + decode) | Output tokens/s/decode GPU |
| --- | --- | ---: | ---: |
| 96491 — H200 FP8 | 2026-03-23 | 8 + 8 | 330.7433719910404 |
| 96352 — GB200 FP4 | 2026-03-23 | 28 + 16 | 3923.7273577760693 |
| 418947 — MI355X FP4 | 2026-05-31 | 8 + 8 | 1815.1030304834485 |

Source URLs remain attached to each row. They are historical reference points, not claims about the newest recipe. Decode calibration continues to use output throughput. Large public response bundles and third-party source snapshots remain in the ignored `docs/research/2026-11-11-workload/` review directory; they are not added to publication artifacts. Its reports record source URLs, response hashes, statuses, row counts and run intervals. Report hashes identify the original HTTP response bodies; the saved JSON snapshots were reformatted.

MLPerf® is a registered trademark of MLCommons Association. Derived throughput and MFU values are AIDC Studio calculations and have not been verified by MLCommons Association. InferenceX is a third-party continuous benchmark; its results require review of model, precision, serving topology, sequence lengths, concurrency and latency conditions before calibration.
