import axios from 'axios';
import { promises as fs } from 'fs';
import { Buffer } from 'buffer';

import { AzureOpenAI } from "openai";
// Configuration
const BHASHINI_ALD_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/audiolangdetection'; // ALD-specific endpoint
const BHASHINI_PIPELINE_URL = 'https://dhruva-api.bhashini.gov.in/services/inference/pipeline'; // Fallback pipeline endpoint
const endpoint = 'https://callbot-openai-resource.openai.azure.com/'; 
const apiKey = '2cLs6HuqI22K6Lul7OLlZJYs8gfTcgIYg75ndxDwQbLlNJXBByhJJQQJ99BFAC77bzfXJ3w3AAABACOGXIwN'; // API key
const BHASHINI_API_KEY = 'y2WxFt5E0WUR2xXpTYp7wGich5vuicaR4sjutFe81XHHaKasuHTokMrrE4va4b1F'; // Bhashini API key
const AUDIO_URL = 'https://drive.google.com/uc?id=1o2qO_ORvuv1bnd7aJ8f9-8jDjl7eYRsH&export=download';
const DEFAULT_LANGUAGE = 'en'; // Fallback language if ALD fails

// Service IDs for Bhashini APIs
const ALD_SERVICE_ID = 'bhashini/iitmandi/audio-lang-detection/gpu';
const ASR_SERVICE_ID = 'ai4bharat/conformer-multilingual-indic-gpu--t4'; // Updated to a previously successful serviceId
const NMT_SERVICE_ID = 'ai4bharat/indictrans-v2-all-gpu--t4';
const TTS_SERVICE_ID = 'Bhashini/IITM/TTS'; // Verify this matches your Postman setup

// Azure OpenAI Configuration (aligned with reference code structure)
const deployment = 'gptforcallbot';
const apiVersion = '2024-04-01-preview';
const modelName = "gpt-4o-mini";

// Initialize Azure OpenAI client
const options = { endpoint, apiKey, deployment, apiVersion };

const client = new AzureOpenAI(options);


// Function to detect language using Bhashini ALD
async function detectLanguage(audioUrl) {
    const aldPayload = {
        config: {
            serviceId: ALD_SERVICE_ID
        },
        audio: [
            {
                audioUri: audioUrl
            }
        ]
    };

    try {
        console.log(`Calling ALD API at ${BHASHINI_ALD_URL}`);
        console.log('ALD Payload:', JSON.stringify(aldPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_ALD_URL, aldPayload, {
            headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('ALD Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        if (!response.data.output || !response.data.output[0]?.langPrediction[0]?.langCode) {
            throw new Error('Unexpected ALD response structure: ' + JSON.stringify(response.data));
        }
        return response.data.output[0].langPrediction[0].langCode;
    } catch (error) {
        console.error('Error in ALD:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to transcribe audio using Bhashini ASR
async function transcribeAudio(audioUrl, sourceLanguage) {
    const asrPayload = {
        pipelineTasks: [{
            taskType: 'asr',
            config: {
                language: {
                    sourceLanguage: sourceLanguage
                },
             //   serviceId: ASR_SERVICE_ID, // Uncommented and using the correct serviceId
                audioFormat: 'wav',
                samplingRate: 16000
            }
        }],
        inputData: {
            audio: [{
                audioUri: audioUrl
            }]
        }
    };

    try {
        console.log('ASR Payload:', JSON.stringify(asrPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, asrPayload, {
            headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('ASR Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].output[0].source;
    } catch (error) {
        console.error('Error in ASR:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to translate text using Bhashini NMT
async function translateText(text, sourceLanguage, targetLanguage) {
    const nmtPayload = {
        pipelineTasks: [{
            taskType: 'translation',
            config: {
                language: {
                    sourceLanguage: sourceLanguage,
                    targetLanguage: targetLanguage
                },
                serviceId: NMT_SERVICE_ID
            }
        }],
        inputData: {
            input: [{
                source: text
            }]
        }
    };

    try {
        console.log('NMT Payload:', JSON.stringify(nmtPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, nmtPayload, {
            headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('NMT Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].output[0].target;
    } catch (error) {
        console.error('Error in NMT:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to generate response using Azure OpenAI API
async function generateResponse(text) {
    try {
        console.log('Azure OpenAI Input:', text); // Debug: Log input
        const response = await client.chat.completions.create({
            model: modelName, // Use the deployment name
            messages: [
                { role: 'system', content: 'You are a helpful legal assistant specializing in Indian law. Provide accurate, concise, and empathetic answers.' },
                { role: 'user', content: text }
            ],
            max_tokens: 4096, // Updated to match reference code
            temperature: 1,
            top_p: 1 // Added to match reference code
        });
        console.log('Azure OpenAI Response:', JSON.stringify(response, null, 2)); // Debug: Log full response
        return response.choices[0].message.content.trim();
    } catch (error) {
        throw error;
    }
}

// Function to convert text to speech using Bhashini TTS
async function textToSpeech(text, targetLanguage) {
    // Shorten the text to avoid potential length issues
    const trimmedText = text.length > 100 ? text.substring(0, 200) + '...' : text;
    const ttsPayload = {
        pipelineTasks: [{
            taskType: 'tts',
            config: {
                language: {
                    sourceLanguage: targetLanguage
                },
                serviceId: TTS_SERVICE_ID,
                gender: 'female',
                samplingRate: 8000
            }
        }],
        inputData: {
            input: [{
                source: trimmedText // Use the dynamic text input from Azure OpenAI
            }]
        }
    };

    try {
        console.log('TTS Payload:', JSON.stringify(ttsPayload, null, 2)); // Debug: Log payload
        const response = await axios.post(BHASHINI_PIPELINE_URL, ttsPayload, {
            headers: {
                'Authorization': BHASHINI_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        console.log('TTS Response:', JSON.stringify(response.data, null, 2)); // Debug: Log full response
        return response.data.pipelineResponse[0].audio[0].audioContent;
    } catch (error) {
        console.error('Error in TTS:', {
            message: error.message,
            status: error.response?.status,
            data: error.response?.data
        });
        throw error;
    }
}

// Function to decode Base64 audio and save to file
async function saveAudioFromBase64(base64Audio, outputPath) {
    try {
        const audioBuffer = Buffer.from(base64Audio, 'base64');
        await fs.writeFile(outputPath, audioBuffer);
        console.log(`Audio saved to ${outputPath}`);
    } catch (error) {
        console.error('Error saving audio:', error.message);
        throw error;
    }
}

// Main function to run the call bot
export async function main() {
    try {
        // Step 1: Detect language
        console.log('Detecting language...');
        let sourceLanguage = DEFAULT_LANGUAGE;
        try {
            sourceLanguage = await detectLanguage(AUDIO_URL);
            console.log(`Detected language: ${sourceLanguage}`);
        } catch (error) {
            console.log(`ALD failed, using default language: ${sourceLanguage}`);
        }

        // Step 2: Transcribe audio
        console.log('Transcribing audio...');
        const transcribedText = await transcribeAudio(AUDIO_URL, sourceLanguage);
        console.log(`Transcribed text: ${transcribedText}`);

        // Step 3: Translate to English for Azure OpenAI (if sourceLanguage is not English)
        let inputForOpenAI = transcribedText;
        if (sourceLanguage !== 'en') {
            console.log('Translating to English...');
            inputForOpenAI = await translateText(transcribedText, sourceLanguage, 'en');
            console.log(`Translated to English: ${inputForOpenAI}`);
        }

        // Step 4: Generate response using Azure OpenAI
        console.log('Generating response...');
        const openAIResponse = await generateResponse(inputForOpenAI);
        console.log(`Azure OpenAI response: ${openAIResponse}`);

        // Step 5: Translate response back to source language (if needed)
        let finalResponse = openAIResponse;
        if (sourceLanguage !== 'en') {
            console.log(`Translating response to: ${sourceLanguage}`); // Fixed typo
            finalResponse = await translateText(openAIResponse, 'en', sourceLanguage);
            console.log(`Translated response: ${finalResponse}`);
        }

        // Step 6: Convert response to speech
        console.log('Converting response to speech...');
        const base64Audio = await textToSpeech(finalResponse, sourceLanguage);

        // Step 7: Decode and save audio
        console.log('Saving audio response...');
        await saveAudioFromBase64(base64Audio, 'output_audio.wav');

        console.log('Call bot process completed successfully!');
    } catch (error) {
        console.error('Error in call bot:', {
            message: error.message,
            stack: error.stack
        });
    }
}

// Run the bot
main().catch((err) => {
    console.error("The sample encountered an error:", err);
});