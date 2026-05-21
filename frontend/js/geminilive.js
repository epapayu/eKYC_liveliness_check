const MultimodalLiveResponseType = {
  TEXT: "TEXT",
  AUDIO: "AUDIO",
  SETUP_COMPLETE: "SETUP COMPLETE",
  INTERRUPTED: "INTERRUPTED",
  TURN_COMPLETE: "TURN COMPLETE",
  TOOL_CALL: "TOOL_CALL",
  ERROR: "ERROR",
  INPUT_TRANSCRIPTION: "INPUT_TRANSCRIPTION",
  OUTPUT_TRANSCRIPTION: "OUTPUT_TRANSCRIPTION",
};

class MultimodalLiveResponseMessage {
  constructor(data) {
    this.data = "";
    this.type = "";
    this.endOfTurn = data?.serverContent?.turnComplete || false;

    const parts = data?.serverContent?.modelTurn?.parts;

    try {
      if (data?.setupComplete) {
        this.type = MultimodalLiveResponseType.SETUP_COMPLETE;
      } else if (data?.serverContent?.turnComplete) {
        this.type = MultimodalLiveResponseType.TURN_COMPLETE;
      } else if (data?.serverContent?.interrupted) {
        this.type = MultimodalLiveResponseType.INTERRUPTED;
      } else if (data?.serverContent?.inputTranscription) {
        this.type = MultimodalLiveResponseType.INPUT_TRANSCRIPTION;
        this.data = {
          text: data.serverContent.inputTranscription.text || "",
          finished: data.serverContent.inputTranscription.finished || false,
        };
      } else if (data?.serverContent?.outputTranscription) {
        this.type = MultimodalLiveResponseType.OUTPUT_TRANSCRIPTION;
        this.data = {
          text: data.serverContent.outputTranscription.text || "",
          finished: data.serverContent.outputTranscription.finished || false,
        };
      } else if (data?.toolCall) {
        this.type = MultimodalLiveResponseType.TOOL_CALL;
        this.data = data?.toolCall;
      } else if (parts?.length && parts[0].text) {
        this.data = parts[0].text;
        this.type = MultimodalLiveResponseType.TEXT;
      } else if (parts?.length && parts[0].inlineData) {
        this.data = parts[0].inlineData.data;
        this.type = MultimodalLiveResponseType.AUDIO;
      }
    } catch (err) {
      console.error("Error parsing message data:", err);
    }
  }
}

class FunctionCallDefinition {
  constructor(name, description, parameters, requiredParameters) {
    this.name = name;
    this.description = description;
    this.parameters = parameters;
    this.requiredParameters = requiredParameters;
    this.callback = null;
  }

  getDefinition() {
    return {
      name: this.name,
      description: this.description,
      parameters: {
        type: "OBJECT",
        properties: this.parameters,
        required: this.requiredParameters,
      },
    };
  }

  runFunction(args) {
    if (this.callback) {
      this.callback(args);
    }
  }
}

class GeminiLiveAPI {
  constructor(projectId, expectedUserName = "John Doe") {
    this.projectId = projectId;
    this.expectedUserName = expectedUserName;
    const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    this.proxyUrl = `${wsProtocol}//${window.location.host}/ws`;
    this.model = "gemini-live-2.5-flash-native-audio";
    this.modelUri = `projects/${this.projectId}/locations/us-central1/publishers/google/models/${this.model}`;
    
    this.connected = false;
    this.webSocket = null;
    
    this.functions = [];
    this.functionsMap = {};
    
    // Callback hooks
    this.onReceiveResponse = null;
    this.onOpen = null;
    this.onClose = null;
    this.onError = null;

    // Setup base instructions
    this.systemInstructions = 
      `You are an expert eKYC (electronic Know Your Customer) Verification Agent. ` +
      `Your job is to guide the user through a three-step verification process: ` +
      `1. Facial Liveliness Check: Instruct the user to hold their head steady inside the frame, ` +
      `then turn their head slowly left-to-right, and finally up-and-down. Verify they perform this. ` +
      `2. Voice Check: Ask the user to say clearly: "hello my name is ${this.expectedUserName}". ` +
      `Ensure they speak it clearly and confirm matching identity name. ` +
      `3. Identity Document Scan: Ask the user to hold up their passport or identity card to the camera ` +
      `and keep it steady. Read and extract: Full Name, ID/Passport number, and Address. ` +
      `Confirm whether the extracted details match the stated name "${this.expectedUserName}". ` +
      `Once all steps are successfully finished, immediately execute the 'submit_kyc_metrics' tool ` +
      `with the generated facial confidence score, voice confidence score, identity validation status ("yes" or "no"), ` +
      `and all extracted profile details. Always communicate in a helpful, professional, conversational voice tone.`;
  }

  addFunction(funcDef) {
    this.functions.push(funcDef);
    this.functionsMap[funcDef.name] = funcDef;
  }

  connect() {
    this.webSocket = new WebSocket(this.proxyUrl);
    
    this.webSocket.onopen = () => {
      this.connected = true;
      this.sendSetupMessage();
      if (this.onOpen) this.onOpen();
    };

    this.webSocket.onmessage = (event) => {
      const parsed = JSON.parse(event.data);
      const msg = new MultimodalLiveResponseMessage(parsed);
      
      if (msg.type === MultimodalLiveResponseType.TOOL_CALL) {
        const calls = msg.data.functionCalls || [];
        for (let call of calls) {
          const fName = call.name;
          const fArgs = call.args;
          const fId = call.id;
          
          if (this.functionsMap[fName]) {
            this.functionsMap[fName].runFunction(fArgs);
            // Send dummy completion response back
            this.sendToolResponse(fId, { status: "success" });
          }
        }
      }
      
      if (this.onReceiveResponse) this.onReceiveResponse(msg);
    };

    this.webSocket.onclose = () => {
      this.connected = false;
      if (this.onClose) this.onClose();
    };

    this.webSocket.onerror = (err) => {
      if (this.onError) this.onError(err);
    };
  }

  disconnect() {
    if (this.webSocket) this.webSocket.close();
  }

  sendMessage(msg) {
    if (this.webSocket && this.webSocket.readyState === WebSocket.OPEN) {
      this.webSocket.send(JSON.stringify(msg));
    }
  }

  sendSetupMessage() {
    const tools = this.functions.map(f => f.getDefinition());
    const setup = {
      setup: {
        model: this.modelUri,
        generation_config: {
          response_modalities: ["AUDIO"],
          speech_config: {
            voice_config: {
              prebuilt_voice_config: {
                voice_name: "Puck"
              }
            }
          }
        },
        system_instruction: {
          parts: [{ text: this.systemInstructions }]
        },
        tools: {
          function_declarations: tools
        },
        input_audio_transcription: {},
        output_audio_transcription: {}
      }
    };
    this.sendMessage(setup);
  }

  sendTextMessage(text) {
    const msg = {
      client_content: {
        turns: [{ role: "user", parts: [{ text: text }] }],
        turn_complete: true
      }
    };
    this.sendMessage(msg);
  }

  sendRealtimeMedia(base64Data, mimeType) {
    const msg = {
      realtime_input: {
        media_chunks: [{ mime_type: mimeType, data: base64Data }]
      }
    };
    this.sendMessage(msg);
  }

  sendToolResponse(callId, response) {
    const msg = {
      tool_response: {
        function_responses: [
          {
            id: callId,
            response: response
          }
        ]
      }
    };
    this.sendMessage(msg);
  }
}
