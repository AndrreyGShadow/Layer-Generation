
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

export const generateLayersFromImage = async (
  file: File,
  isSpriteSheet: boolean
): Promise<GeneratedLayer[]> => {
    if (!process.env.API_KEY) {
        throw new Error("API_KEY environment variable is not set.");
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

    const base64Data = await fileToBase64(file);

    const spriteSheetInstruction = isSpriteSheet
        ? "This image IS a sprite sheet. Your primary task is to identify each individual sprite. Generate a separate layer for each sprite, named sequentially (e.g., 'Sprite 1', 'Sprite 2'). Ignore all other instructions if it's a sprite sheet."
        : "If you detect this is a sprite sheet, separate each sprite into its own layer automatically.";

    const prompt = `
You are an expert AI photo editor that deconstructs images into a layer hierarchy, similar to a PSD file. Analyze the provided image and perform the following tasks:
1.  **Background Detection**: If the image has a distinct background, separate the foreground subjects from it. If the image has a fake checkerboard transparency pattern, treat it as a background to be removed, and clean the edges of the foreground object. Create a layer named 'Background'.
2.  **Object Segmentation**: Identify every distinct and significant object, character, or text element in the foreground.
3.  **Layer Generation**: For each identified element (including the background), generate a separate, full-sized PNG image with a transparent background containing only that element.
4.  **Occlusion Reconstruction**: If an element is partially obscured by another foreground element, attempt to realistically reconstruct the hidden parts in its layer.
5.  **Logical Naming**: Name each layer logically (e.g., 'Main Character', 'Logo', 'Caption Text'). If an object is inside a box with a caption, try to create separate layers for the object, the box, and the caption.
6.  **Sprite Sheet Handling**: ${spriteSheetInstruction}

Return the result as a JSON object. The JSON must be an array of objects, where each object represents a layer and has two keys: "name" (a string for the layer name) and "image" (a base64 encoded string of the PNG image data for that layer). The first layer in the array should be the bottom-most layer (usually the background).
`;

    const responseSchema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: "Logical name for the layer."
          },
          image: {
            type: Type.STRING,
            description: "Base64 encoded string of the PNG image data for the layer."
          }
        },
        required: ['name', 'image']
      }
    };

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-pro',
      contents: {
        parts: [
          { inlineData: { mimeType: file.type, data: base64Data } },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: responseSchema,
      },
    });
    
    // The response text is a string, which needs to be parsed into a JSON object.
    const rawJson = response.text.trim();
    try {
        const parsedJson = JSON.parse(rawJson);
        return parsedJson as GeneratedLayer[];
    } catch(e) {
        console.error("Failed to parse Gemini response:", rawJson);
        throw new Error("Received an invalid JSON response from the AI model.");
    }
};
