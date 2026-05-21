// Global State References
let client = null;
let audioStreamer = null;
let videoStreamer = null;
let audioPlayer = null;
let activeUserBubble = null;
let activeAssistantBubble = null;

// Cache DOM elements
const el = {
  connectBtn: document.getElementById("connectBtn"),
  disconnectBtn: document.getElementById("disconnectBtn"),
  userName: document.getElementById("userName"),
  projectId: document.getElementById("projectId"),
  startMediaBtn: document.getElementById("startMediaBtn"),
  videoPreview: document.getElementById("videoPreview"),
  cameraPlaceholder: document.getElementById("cameraPlaceholder"),
  recordingIndicator: document.getElementById("recordingIndicator"),
  micSelect: document.getElementById("micSelect"),
  cameraSelect: document.getElementById("cameraSelect"),
  chatContainer: document.getElementById("chatContainer"),
  chatInput: document.getElementById("chatInput"),
  sendBtn: document.getElementById("sendBtn"),
  connectionStatus: document.getElementById("connectionStatus"),
  fpsDisplay: document.getElementById("fpsDisplay"),
  tabChatBtn: document.getElementById("tabChatBtn"),
  tabDashboardBtn: document.getElementById("tabDashboardBtn"),
  panelChat: document.getElementById("panelChat"),
  panelDashboard: document.getElementById("panelDashboard"),
  
  // Dashboard Metrics
  statusIcon: document.getElementById("statusIcon"),
  statusBadge: document.getElementById("statusBadge"),
  statusMsg: document.getElementById("statusMsg"),
  lblFacialScore: document.getElementById("lblFacialScore"),
  barFacialScore: document.getElementById("barFacialScore"),
  lblVoiceScore: document.getElementById("lblVoiceScore"),
  barVoiceScore: document.getElementById("barVoiceScore"),
  kycExtractedName: document.getElementById("kycExtractedName"),
  kycExtractedId: document.getElementById("kycExtractedId"),
  kycExtractedAddress: document.getElementById("kycExtractedAddress")
};

// Tab navigation logic
el.tabChatBtn.addEventListener("click", () => toggleTab(true));
el.tabDashboardBtn.addEventListener("click", () => toggleTab(false));

function toggleTab(showChat) {
  if (showChat) {
    el.tabChatBtn.className = "w-1/2 py-3 text-sm font-bold text-indigo-400 border-b-2 border-indigo-400 focus:outline-none flex items-center justify-center space-x-2";
    el.tabDashboardBtn.className = "w-1/2 py-3 text-sm font-bold text-slate-400 border-b-2 border-transparent hover:text-slate-200 focus:outline-none flex items-center justify-center space-x-2";
    el.panelChat.classList.remove("hidden");
    el.panelDashboard.classList.add("hidden");
  } else {
    el.tabChatBtn.className = "w-1/2 py-3 text-sm font-bold text-slate-400 border-b-2 border-transparent hover:text-slate-200 focus:outline-none flex items-center justify-center space-x-2";
    el.tabDashboardBtn.className = "w-1/2 py-3 text-sm font-bold text-indigo-400 border-b-2 border-indigo-400 focus:outline-none flex items-center justify-center space-x-2";
    el.panelChat.classList.add("hidden");
    el.panelDashboard.classList.remove("hidden");
  }
}

// Connect Trigger
el.connectBtn.addEventListener("click", async () => {
  const pId = el.projectId.value.trim();
  const name = el.userName.value.trim();
  
  if (!pId || !name) {
    alert("Please enter both Your Name and GCP Project ID.");
    return;
  }

  el.connectionStatus.textContent = "Connecting...";
  
  // Reset KYC Dashboard state
  resetKYCDashboard();

  client = new GeminiLiveAPI(pId, name);
  
  // Add custom submit_kyc_metrics tool definition
  const submitKycTool = new FunctionCallDefinition(
    "submit_kyc_metrics",
    "Call this tool to submit final evaluation scores and extracted document data once eKYC tasks are fully finished.",
    {
      verification_success: { type: "BOOLEAN", description: "Overall validation outcome (true if success, false if failed)" },
      facial_score: { type: "NUMBER", description: "Liveliness verification match score between 0.0 and 1.0" },
      voice_score: { type: "NUMBER", description: "Voice validation verification match score between 0.0 and 1.0" },
      identity_validation: { type: "STRING", description: "Validation check outcome: yes/no" },
      identity_extraction: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING", description: "Extracted full name" },
          id_no: { type: "STRING", description: "Extracted Passport or ID number" },
          address: { type: "STRING", description: "Extracted address details" }
        },
        required: ["name", "id_no"]
      }
    },
    ["verification_success", "facial_score", "voice_score", "identity_validation", "identity_extraction"]
  );

  submitKycTool.callback = (args) => {
    renderKYCResults(args);
  };

  client.addFunction(submitKycTool);

  // Set Callback Hooks
  client.onOpen = () => {
    el.connectionStatus.textContent = "Connected";
    el.connectBtn.classList.add("hidden");
    el.disconnectBtn.classList.remove("hidden");
    el.startMediaBtn.removeAttribute("disabled");
    addSystemMessage("System: Connected to eKYC Secure Gateway. Start camera & mic below.");
  };

  client.onClose = () => {
    handleDisconnectState();
  };

  client.onError = (err) => {
    console.error("Proxy Socket Error:", err);
    addSystemMessage(`System Error: Connection failed.`);
  };

  client.onReceiveResponse = (msg) => {
    if (msg.type === MultimodalLiveResponseType.TEXT) {
      addChatMessage(msg.data, "assistant");
    } else if (msg.type === MultimodalLiveResponseType.AUDIO) {
      if (audioPlayer) audioPlayer.play(msg.data);
    } else if (msg.type === MultimodalLiveResponseType.INPUT_TRANSCRIPTION) {
      handleLiveTranscription(msg.data.text, "user-transcript", msg.data.finished);
    } else if (msg.type === MultimodalLiveResponseType.OUTPUT_TRANSCRIPTION) {
      handleLiveTranscription(msg.data.text, "assistant", msg.data.finished);
    } else if (msg.type === MultimodalLiveResponseType.INTERRUPTED) {
      if (audioPlayer) audioPlayer.interrupt();
      if (activeAssistantBubble) {
        activeAssistantBubble.textContent += "... [Interrupted]";
        activeAssistantBubble = null;
      }
      addSystemMessage("[Interrupted]");
    }
  };

  client.connect();
  
  // Init Audio playback
  audioPlayer = new AudioPlayer();
  await audioPlayer.init();
});

// Disconnect Trigger
el.disconnectBtn.addEventListener("click", () => {
  if (client) client.disconnect();
});

function handleDisconnectState() {
  el.connectionStatus.textContent = "Disconnected";
  el.connectBtn.classList.remove("hidden");
  el.disconnectBtn.classList.add("hidden");
  el.startMediaBtn.setAttribute("disabled", "true");
  el.recordingIndicator.classList.add("hidden");
  el.fpsDisplay.classList.add("hidden");
  
  activeUserBubble = null;
  activeAssistantBubble = null;
  
  stopStreams();
  addSystemMessage("System: Session disconnected.");
}

// Media Trigger
let mediaStreamingActive = false;
el.startMediaBtn.addEventListener("click", async () => {
  if (!mediaStreamingActive) {
    try {
      audioStreamer = new AudioStreamer(client);
      videoStreamer = new VideoStreamer(client);
      
      const selectedMic = el.micSelect.value || null;
      const selectedCamera = el.cameraSelect.value || null;
      
      el.cameraPlaceholder.classList.add("hidden");
      await videoStreamer.start(selectedCamera, el.videoPreview);
      await audioStreamer.start(selectedMic);
      
      el.recordingIndicator.classList.remove("hidden");
      el.fpsDisplay.classList.remove("hidden");
      
      el.startMediaBtn.innerHTML = `<i class="fa-solid fa-video-slash"></i> <span>Stop Video & Mic</span>`;
      mediaStreamingActive = true;
      
      addSystemMessage("System: Video & Microphone streaming enabled.");
    } catch (err) {
      alert("Could not start media input devices: " + err.message);
    }
  } else {
    stopStreams();
  }
});

function stopStreams() {
  if (audioStreamer) {
    audioStreamer.stop();
    audioStreamer = null;
  }
  if (videoStreamer) {
    videoStreamer.stop();
    videoStreamer = null;
  }
  el.cameraPlaceholder.classList.remove("hidden");
  el.videoPreview.hidden = true;
  el.recordingIndicator.classList.add("hidden");
  el.fpsDisplay.classList.add("hidden");
  el.startMediaBtn.innerHTML = `<i class="fa-solid fa-video"></i> <span>Start Video & Mic</span>`;
  mediaStreamingActive = false;
}

// Chat input text trigger
el.sendBtn.addEventListener("click", dispatchUserMessage);
el.chatInput.addEventListener("keypress", (e) => {
  if (e.key === "Enter") dispatchUserMessage();
});

function dispatchUserMessage() {
  const text = el.chatInput.value.trim();
  if (!text || !client) return;
  
  addChatMessage(text, "user");
  client.sendTextMessage(text);
  el.chatInput.value = "";
}

function getBubbleClasses(type) {
  switch (type) {
    case "system":
      return "text-slate-400 text-center text-xs bg-slate-900/50 border border-slate-800/60 rounded-lg py-2 px-3 font-mono my-2 block w-full";
    case "user":
      return "bg-indigo-600 text-slate-100 rounded-2xl rounded-tr-none max-w-[85%] ml-auto py-2.5 px-4 text-sm shadow-md w-fit my-2 block text-right clear-both";
    case "user-transcript":
      return "text-slate-300 bg-slate-700/40 border border-slate-700/60 rounded-2xl rounded-tr-none max-w-[85%] ml-auto py-2 px-3 text-sm w-fit italic my-2 block text-right clear-both";
    case "assistant":
      return "bg-slate-700 text-slate-100 rounded-2xl rounded-tl-none max-w-[85%] mr-auto py-2.5 px-4 text-sm shadow-md w-fit leading-relaxed my-2 block clear-both";
    default:
      return "";
  }
}

// Render helpers
function addSystemMessage(text) {
  const div = document.createElement("div");
  div.className = getBubbleClasses("system");
  div.textContent = text;
  el.chatContainer.appendChild(div);
  el.chatContainer.scrollTop = el.chatContainer.scrollHeight;
}

function addChatMessage(text, type, isAppend = false) {
  const msgs = el.chatContainer.querySelectorAll("div");
  const last = msgs[msgs.length - 1];
  const classList = getBubbleClasses(type);
  
  if (isAppend && last && last.className === classList) {
    last.textContent = text;
  } else {
    const div = document.createElement("div");
    div.className = classList;
    div.textContent = text;
    el.chatContainer.appendChild(div);
  }
  el.chatContainer.scrollTop = el.chatContainer.scrollHeight;
}

function handleLiveTranscription(text, type, finished) {
  let activeBubble = type === "user-transcript" ? activeUserBubble : activeAssistantBubble;
  const classList = getBubbleClasses(type);
  
  if (!activeBubble) {
    // Create a new bubble
    activeBubble = document.createElement("div");
    activeBubble.className = classList;
    el.chatContainer.appendChild(activeBubble);
    
    // Store reference
    if (type === "user-transcript") {
      activeUserBubble = activeBubble;
    } else {
      activeAssistantBubble = activeBubble;
    }
  }
  
  // Append text content if new text is provided
  if (text) {
    activeBubble.textContent += text;
  }
  
  // If finished, clear reference so next turn creates a new bubble
  if (finished) {
    if (type === "user-transcript") {
      activeUserBubble = null;
    } else {
      activeAssistantBubble = null;
    }
  }
  
  el.chatContainer.scrollTop = el.chatContainer.scrollHeight;
}

// Devices Enumeration
async function enumerateDevices() {
  const list = await navigator.mediaDevices.enumerateDevices();
  el.micSelect.innerHTML = '<option value="">Default Mic</option>';
  el.cameraSelect.innerHTML = '<option value="">Default Camera</option>';
  
  list.forEach(d => {
    const opt = document.createElement("option");
    opt.value = d.deviceId;
    if (d.kind === "audioinput") {
      opt.textContent = d.label || `Mic ${d.deviceId.substring(0, 6)}`;
      el.micSelect.appendChild(opt);
    } else if (d.kind === "videoinput") {
      opt.textContent = d.label || `Camera ${d.deviceId.substring(0, 6)}`;
      el.cameraSelect.appendChild(opt);
    }
  });
}

// Dashboard Helpers
function resetKYCDashboard() {
  el.statusIcon.className = "fa-solid fa-circle-notch animate-spin text-4xl text-slate-400";
  el.statusBadge.className = "px-3 py-1 rounded-full text-xs font-bold tracking-wide bg-slate-700 text-slate-300 uppercase";
  el.statusBadge.textContent = "Verification Pending";
  el.statusMsg.textContent = "The eKYC Agent has not started or completed the checks yet.";
  
  el.lblFacialScore.textContent = "N/A";
  el.barFacialScore.style.width = "0%";
  el.lblVoiceScore.textContent = "N/A";
  el.barVoiceScore.style.width = "0%";
  
  el.kycExtractedName.textContent = "N/A";
  el.kycExtractedId.textContent = "N/A";
  el.kycExtractedAddress.textContent = "N/A";
}

function renderKYCResults(data) {
  // Shift to KYC Dashboard Tab automatically
  toggleTab(false);
  
  const isSuccess = data.verification_success;
  
  if (isSuccess) {
    el.statusIcon.className = "fa-solid fa-circle-check text-5xl text-emerald-400";
    el.statusBadge.className = "px-3 py-1 rounded-full text-xs font-bold tracking-wide bg-emerald-900/50 text-emerald-300 border border-emerald-700 uppercase";
    el.statusBadge.textContent = "VERIFIED SUCCESS";
    el.statusMsg.textContent = "All liveliness and document validation steps successfully completed.";
  } else {
    el.statusIcon.className = "fa-solid fa-circle-xmark text-5xl text-rose-400";
    el.statusBadge.className = "px-3 py-1 rounded-full text-xs font-bold tracking-wide bg-rose-900/50 text-rose-300 border border-rose-700 uppercase";
    el.statusBadge.textContent = "VERIFICATION FAILED";
    el.statusMsg.textContent = "The verification was rejected. Match scores failed verification thresholds.";
  }
  
  // Populate Scores
  const fScorePercent = Math.round(data.facial_score * 100);
  const vScorePercent = Math.round(data.voice_score * 100);
  
  el.lblFacialScore.textContent = `${fScorePercent}%`;
  el.barFacialScore.style.width = `${fScorePercent}%`;
  
  el.lblVoiceScore.textContent = `${vScorePercent}%`;
  el.barVoiceScore.style.width = `${vScorePercent}%`;
  
  // Populate Details
  const ext = data.identity_extraction || {};
  el.kycExtractedName.textContent = ext.name || "N/A";
  el.kycExtractedId.textContent = ext.id_no || "N/A";
  el.kycExtractedAddress.textContent = ext.address || "N/A";
  
  addSystemMessage(`System: eKYC evaluation completed. Result: ${isSuccess ? 'VERIFIED SUCCESS' : 'VERIFICATION FAILED'}`);
}

// Start-up
window.addEventListener("DOMContentLoaded", () => {
  enumerateDevices();
});
