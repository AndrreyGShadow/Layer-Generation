
import { GoogleGenAI, Type } from "@google/genai";
import { GeneratedLayer } from '../types';

const fileToBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      // remove the prefix 'data:image/png;base64,'
      resolve(result.split(',')[1]);
    };
    reader.onerror = (error) => reject(error);
  });

export async function* generateLayersFromImage(
  file: File,
  isSpriteSheet: boolean,
  isCutout: boolean
): AsyncGenerator<GeneratedLayer, void, undefined> {
    if (!process.env.API_KEY) {
        throw new Error("API_KEY environment variable is not set.");
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const base64Data = await fileToBase64(file);

    const cutoutInstruction = isCutout
    ? "The provided image is a pre-cutout subject on a transparent background. Your task is to intelligently segment this subject into its constituent parts. For example, if it's a character, separate the head, torso, arms, legs, and accessories. Do NOT search for a 'background' layer. Name the layers based on the body part or object segment."
    : `1.  **Background Detection**: If the image has a distinct background, separate the foreground subjects from it. If the image has a fake checkerboard transparency pattern, treat it as a background to be removed, and clean the edges of the foreground object. Create a layer named 'Background'.`;

    const spriteSheetInstruction = isSpriteSheet
        ? "This image IS a sprite sheet. Your primary task is to identify each individual sprite. Generate a separate layer for each sprite, named sequentially (e.g., 'Sprite 1', 'Sprite 2'). This instruction overrides all others."
        : "If you detect this is a sprite sheet, separate each sprite into its own layer automatically.";

    const prompt = `
You are an expert AI photo editor that deconstructs images into a layer hierarchy, similar to a PSD file. Analyze the provided image and perform the following tasks:

${spriteSheetInstruction}

If it is NOT a sprite sheet, follow these instructions:
${cutoutInstruction}
2.  **Object Segmentation**: Identify every distinct and significant object, character, or text element in the foreground.
3.  **Layer Generation**: For each identified element (including the background, if any), generate a separate, full-sized PNG image with a transparent background containing only that element.
4.  **Occlusion Reconstruction**: If an element is partially obscured by another foreground element, attempt to realistically reconstruct the hidden parts in its layer.
5.  **Logical Naming**: Name each layer logically (e.g., 'Main Character', 'Logo', 'Caption Text'). If an object is inside a box with a caption, try to create separate layers for the object, the box, and the caption.

IMPORTANT: Your response MUST be a stream of newline-delimited JSON objects (NDJSON). Each JSON object on a new line must represent a single layer and have two keys: "name" (a string for the layer name) and "image" (a base64 encoded string of the PNG image data for that layer). The first layer in the stream should be the bottom-most layer. Example:
{"name": "Background", "image": "..."}
{"name": "Character", "image": "..."}
`;
    
    const response = await ai.models.generateContentStream({
      model: 'gemini-2.5-pro',
      contents: {
        parts: [
          { inlineData: { mimeType: file.type, data: base64Data } },
          { text: prompt },
        ],
      },
    });
    
    let buffer = '';
    for await (const chunk of response) {
        buffer += chunk.text;
        let newlineIndex;
        while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
            const line = buffer.substring(0, newlineIndex).trim();
            buffer = buffer.substring(newlineIndex + 1);
            if (line) {
                try {
                    const parsed = JSON.parse(line);
                    yield parsed as GeneratedLayer;
                } catch (e) {
                    console.error("Failed to parse streamed JSON line:", line, e);
                }
            }
        }
    }
    // Process any remaining data in the buffer after the loop
    if (buffer.trim()) {
        try {
            const parsed = JSON.parse(buffer.trim());
            yield parsed as GeneratedLayer;
        } catch (e) {
            console.error("Failed to parse final buffered JSON:", buffer.trim(), e);
        }
    }
};

export const removeBackgroundFromLayer = async (base64Data: string): Promise<string> => {
     if (!process.env.API_KEY) {
        throw new Error("API_KEY environment variable is not set.");
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const prompt = `
You are an expert photo editing tool. Your only task is to take the provided image and remove its background.
Isolate the primary subject of the image and return it on a fully transparent background.
The output must be a single layer.
Return the result as a JSON object with a single key "image" which is the base64 encoded string of the resulting PNG.
`;
    
    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            image: {
                type: Type.STRING,
                description: "Base64 encoded string of the PNG image data with background removed."
            }
        },
        required: ['image']
    };

    const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
            parts: [
                { inlineData: { mimeType: 'image/png', data: base64Data } },
                { text: prompt },
            ],
        },
        config: {
            responseMimeType: 'application/json',
            responseSchema: responseSchema,
        },
    });

    try {
        const rawJson = response.text.trim();
        const parsed = JSON.parse(rawJson);
        return parsed.image;
    } catch (e) {
        console.error("Failed to parse background removal response:", response.text);
        throw new Error("Received an invalid response from the AI for background removal.");
    }
}
