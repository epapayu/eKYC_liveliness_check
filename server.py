import asyncio
import json
import mimetypes
import os
import ssl
import certifi
import google.auth
from google.auth.transport.requests import Request
import websockets
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

app = FastAPI()

# Constants
HTTP_PORT = int(os.environ.get("PORT", 8000))
WS_PORT = 8080
API_HOST = "us-central1-aiplatform.googleapis.com"
SERVICE_URL = f"wss://{API_HOST}/ws/google.cloud.aiplatform.v1beta1.LlmBidiService/BidiGenerateContent"

def generate_access_token():
    """Retrieves an access token using Google Cloud Application Default Credentials."""
    try:
        creds, _ = google.auth.default()
        if not creds.valid:
            creds.refresh(Request())
        return creds.token
    except Exception as e:
        print(f"❌ Error generating access token: {e}")
        print("👉 Please run: gcloud auth application-default login")
        return None

async def relay_stream(source: WebSocket, destination: websockets.WebSocketClientProtocol, is_to_gemini: bool):
    """Relays WebSocket messages between frontend and Gemini API."""
    try:
        if is_to_gemini:
            # Relaying: Client -> Gemini
            async for message in source.iter_text():
                data = json.loads(message)
                await destination.send(json.dumps(data))
        else:
            # Relaying: Gemini -> Client
            async for message in destination:
                data = json.loads(message)
                await source.send_json(data)
    except Exception as e:
        print(f"Relay closed ({'To Gemini' if is_to_gemini else 'From Gemini'}): {e}")

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    print("🔌 New client connected to secure proxy.")
    
    # Generate Google auth token
    token = generate_access_token()
    if not token:
        await websocket.close(code=1008, reason="Authentication failed")
        return
        
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    }
    
    ssl_context = ssl.create_default_context(cafile=certifi.where())
    
    try:
        print("Connecting to Vertex AI Gemini Live API...")
        async with websockets.connect(SERVICE_URL, additional_headers=headers, ssl=ssl_context) as gemini_ws:
            print("✅ Connected to Gemini Live API")
            
            # Setup dual relay tasks
            task_to_gemini = asyncio.create_task(relay_stream(websocket, gemini_ws, is_to_gemini=True))
            task_from_gemini = asyncio.create_task(relay_stream(websocket, gemini_ws, is_to_gemini=False))
            
            await asyncio.wait([task_to_gemini, task_from_gemini], return_when=asyncio.FIRST_COMPLETED)
            
            task_to_gemini.cancel()
            task_from_gemini.cancel()
    except WebSocketDisconnect:
        print("🔌 Client disconnected.")
    except Exception as e:
        print(f"❌ Error in secure proxy: {e}")
    finally:
        try:
            await websocket.close()
        except:
            pass

# Mount static files to serve web app
frontend_path = os.path.join(os.path.dirname(__file__), "frontend")
app.mount("/", StaticFiles(directory=frontend_path, html=True), name="frontend")

if __name__ == "__main__":
    import uvicorn
    print(f"🚀 Starting eKYC Webapp on http://localhost:{HTTP_PORT}")
    uvicorn.run(app, host="0.0.0.0", port=HTTP_PORT)
