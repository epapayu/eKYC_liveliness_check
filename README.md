# Gemini Live eKYC Verification Web App

A fully functional, responsive, and secure real-time web application powered by the **Gemini Multimodal Live API (WebSocket)** to perform automated eKYC (electronic Know Your Customer) identity verification.

The application streams the user's camera and microphone directly to the Gemini Live Agent via a secure local FastAPI WebSocket proxy. The agent guides the user step-by-step through biometric facial liveliness checks, voice speech verification, and identity document data extraction.

---

## Key Features

*   **Facial Liveliness Biometric Check**: The agent prompts the user to align their face inside an overlay guide and turn their head slowly (left to right, up and down) to verify physical presence and prevent spoofing.
*   **Vocal/Speech Identity Check**: The agent instructs the user to speak: *"hello my name is {user name}"* to verify vocal match and speech clarity.
*   **ID Document Scanning & Info Extraction**: The user holds up their passport or identity card. The agent inspects the card, extracts profile details (Full Name, ID/Passport Number, and Registered Address), and cross-references them with the stated name.
*   **Automated eKYC Results Dashboard**: Upon successful verification, the agent triggers a custom function call (`submit_kyc_metrics`) sending back match scores (facial score, voice score) and extracted profile details, instantly populating a styled dashboard.
*   **Responsive Split UI Layout**: Built in a clean 2/3 (Camera stream & face guide outline) and 1/3 (Interactive conversation history transcript & results dashboard card) grid partition.
*   **Secure OAuth API Gateway**: Includes a local Python backend proxy serving frontend assets and securely resolving Google Application Default Credentials (ADC) to authenticate the WebSocket tunnel without exposing any API credentials to the client.

---

## Tech Stack

### Front-End (Client Layer)
*   **HTML5 / CSS3**: Split-screen structure styled with **Tailwind CSS** and FontAwesome icons.
*   **Web Audio AudioWorklets**: High-performance, low-latency browser recording (`capture.worklet.js` converting Float32 to raw 16kHz PCM16) and playback (`playback.worklet.js` playing back raw 24kHz PCM).
*   **Vanilla JavaScript**: Client WebSocket controller (`geminilive.js`) registering custom tools, managing session configs, and orchestrating the UI (`script.js`).

### Back-End (Proxy Layer)
*   **FastAPI / Uvicorn**: Fast, asynchronous Python HTTP and WebSocket server hosting the frontend static files and the secure relay tunnel.
*   **Websockets / Aiohttp**: Relays bidirectional media chunks (base64 PCM audio and base64 JPEG camera frames at ~1 FPS) between the browser and Google Cloud Vertex AI.
*   **Google Auth**: Automatically resolves regional default credentials to fetch and refresh OAuth bearer tokens securely.

---

## Development & Optimization Journey

Developing a real-time vision and voice AI application presented unique engineering challenges:
1.  **Local/Remote Networking (Cloudtop Integration)**: Since development was conducted on a sandboxed Cloudtop VM, direct localhost port binding was unreachable from a physical local browser. We engineered a secure SSH port-forwarding tunnel system (`-L 8000:localhost:8000`) to securely forward port 8000 and load the UI inside the Macbook's native browser, securing private Google GCP network boundaries.
2.  **GCP Service Activation**: We diagnosed that model disconnections on startup were caused by disabled Vertex AI APIs. We resolved this by enabling `aiplatform.googleapis.com` and dynamically switching the active gcloud quota project and ADC to `PROJECT_ID`.
3.  **Model Identifier Alignment**: We aligned the client SDK model to **`gemini-live-2.5-flash-native-audio`**, which is the exact official stable model serving Gemini Live API inside Vertex AI Enterprise Agent Platform.
4.  **Smooth Live Speech Transcriptions**: We resolved a bug where word-by-word transcription chunks were overwriting the text bubble (leaving only the very last word, e.g., `"down."` or `"metrics."`) or repeating bubbles on Turn Complete. We rewrote `script.js` to dynamically append (`+=`) incremental chunks into a single active bubble state (`activeUserBubble`/`activeAssistantBubble`) and cleanly finalize it once `finished = true`.
5.  **Tailwind CDN Compatibility**: To eliminate uncompiled PostCSS `@apply` directives which browsers reject in static files, we mapped the chat bubbles directly to full inline Tailwind utility class lists inside JavaScript, enabling the Tailwind CDN script to compile styles on-the-fly with zero build-time overhead.
