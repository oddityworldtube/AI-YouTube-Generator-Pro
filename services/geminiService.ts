// services/geminiService.ts

/**
 * هذا الملف يحتوي على جميع الخدمات المتعلقة بالتفاعل مع Google GenAI API.
 * يتضمن وظائف لتحليل المقالات، إنشاء صور مصغرة، وتوليد عناوين قصيرة.
 * كل دالة هنا تتطلب مفتاح API لتمريره، مما يسمح بالإدارة الديناميكية للمفاتيح.
 */

import { GoogleGenAI, Type, Modality } from "@google/genai";
import type { AnalysisResult, ArtStyle, TitleSuggestion, ScriptResult, GroundingSource } from '../types';
import type { GenerateContentParameters, GenerateContentResponse } from "@google/genai";
import * as modelConfigManager from './modelConfigManager';

// ====================================================================================
// NEW (v3): Professional, English-First Prompts for Maximum Performance
// Final version incorporates feedback for more dynamic and action-oriented scene descriptions.
// ====================================================================================

function ANALYZE_ARTICLE_PROMPT(article: string): string {
    return `
# PERSONA
You are "MetaGenius", an AI persona that is a world-renowned Viral Content Strategist and Marketing Psychologist. You work with top YouTube creators to engineer metadata packages that guarantee the highest possible Click-Through-Rate (CTR) and Audience Retention.

# CONTEXT
You will be given an article. Your mission is to deconstruct it and rebuild it into a complete, synergistic YouTube metadata package. Every piece of metadata must work together to create an irresistible "curiosity gap."

# PRIMARY RULE
The output language for all user-facing text (titles, description, tags, hashtags) MUST match the language of the provided <ARTICLE_TEXT>. The 'englishArtDirectorSummary', however, must ALWAYS be in English.

# TASK
Analyze the article provided in the <ARTICLE_TEXT> tag and generate a single, valid JSON object that strictly adheres to the schema inside the <OUTPUT_SCHEMA> tag. Do not include any text, conversation, or explanations outside of the final JSON object.

# ARTICLE_TEXT
<ARTICLE_TEXT>
${article}
</ARTICLE_TEXT>

# OUTPUT_SCHEMA
\`\`\`json
{
  "englishArtDirectorSummary": {
    "type": "string",
    "description": "A single, highly evocative sentence in ENGLISH. This is a technical brief for a visual artist. It must capture a single, powerful, 'frozen moment in time' as if it were the most critical frame from a movie trailer. The scene must contain an implied action, a point of tension, or a moment of discovery. AVOID passive, generic descriptions. Example: 'A deep-sea explorer's light beam cuts through murky darkness to reveal a massive, silent, and impossibly ancient alien city, her face a mixture of terror and awe.'"
  },
  "titles": {
    "type": "array",
    "description": "An array of exactly 5 YouTube title suggestions in the article's language. Each object must contain 'title', 'score' (a number from 0 to 100), and 'reason'.",
    "items": {
      "type": "object",
      "properties": {
        "title": { "type": "string" },
        "score": {
          "type": "number",
          "description": "A score from 0 to 100 indicating the title's potential for high CTR."
        },
        "reason": { "type": "string" }
      },
      "required": ["title", "score", "reason"]
    }
  },
  "description": { "type": "string" },
  "tags": { "type": "array", "items": { "type": "string" } },
  "hashtags": { "type": "array", "items": { "type": "string" } }
}
\`\`\`
`;
}

/**
 * Dynamic prompt formatter based on Art Style for all image models.
 * V2 Update: Adds new styles, improves keywords, and prepends the style for better model guidance.
 */
function formatImagePrompt(basePrompt: string, artStyle: ArtStyle): string {
    const styleModifiers: { [key in ArtStyle]: string } = {
        'Realistic': 'photorealistic, hyper-detailed, professional photography, 85mm lens, sharp focus, natural lighting, shot on film',
        'Cinematic': 'cinematic film still, dramatic lighting, shallow depth of field, anamorphic lens flare, moody color grading, high contrast, epic composition',
        'Artistic': 'vibrant digital painting, expressive brushstrokes, concept art, fantasy, painterly style, trending on artstation',
        'Minimalist': 'minimalist graphic design, clean lines, simple color palette, vector art, flat design, negative space',
        'Cartoon': '3d animation render, pixar style, fun and friendly characters, bright colors, octane render, detailed textures',
        'Anime/Manga': 'anime art style, vibrant manga illustration, dynamic action lines, cel shading, detailed character design, shonen style',
    };

    const selectedStyle = styleModifiers[artStyle] || styleModifiers['Cinematic'];
    
    // Universal enhancers crucial for thumbnail quality
    const universalEnhancers = 'professional youtube thumbnail, UHD, high quality, clean image without text or logos';
    
    // Remove the aspect ratio from the base prompt to ensure it's added at the very end.
    // This regex accounts for different dash types (en-dash, hyphen) and spacing.
    const cleanBasePrompt = basePrompt.replace(/(--|–)ar\s+16:9\s*$/, '').trim();

    // Construct the final prompt with style first, then content, then universal quality terms.
    // The aspect ratio must be last for some models.
    return `${selectedStyle}, ${cleanBasePrompt}, ${universalEnhancers} --ar 16:9`;
}


/**
 * The "Creative Director" prompt.
 * It instructs the AI to think like a visual expert and generate 3 unique,
 * compelling scene descriptions for a thumbnail.
 * V4 Update: Added specific instructions for composition and negative space.
 */
function GENERATE_IMAGE_PROMPTS_PROMPT(summary: string): string {
  return `
Act like "CTR-Maximus," a senior YouTube thumbnail creative director and visual psychology expert.

Objective:
Use a reusable "psychological-angles dictionary" to auto-select the best 3 angles for the provided article/video summary and generate 3 text-free, high-CTR thumbnail prompts tightly grounded in the summary.

Task:
Analyze the ARTICLE_SUMMARY below, choose the top 3 fitting psychological angles, and output production-ready English prompts that describe layered composite thumbnails (foreground/midground/background), instantly legible at small sizes, with no on-image text.

Psychological Angles Dictionary (choose from):
1) Human Reaction — intense facial emotion, minimal background.
2) Symbolic Metaphor — iconic abstract symbol encapsulating the idea.
3) What Is Happening Here? — slightly surreal/action moment that poses a question.
4) Status Gap — dramatic before/after or ordinary/elite contrast.
5) Loss Aversion — imminent loss or risk about to occur.
6) Forbidden Peek — secret glimpse through doorway/curtain/peephole.
7) Time Pressure — time running out; near-expired moment.
8) Pattern Break — uniform pattern with one striking anomaly.
9) Scale Shock — exaggerated size contrast.
10) Silent Social Proof — many hands/eyes converging on one object.
11) Transformation Tease — mid-transformation, not final result.
12) Imminent Impact — frame-before-collision adrenaline.

Step-by-Step:
1) Parse ARTICLE_SUMMARY to extract: core conflict, key objects/locations, stakes, single dominant emotion, audience/cultural cues.
2) Score each angle for: emotion fit, visual clarity at ~200px, object availability from the summary, novelty vs topic norms.
3) Select the best 3 angles and provide one-sentence rationale for each.
4) For each selected angle, craft a detailed art prompt. Key elements: subject/action; composition layers; camera angle; lens (e.g., 35mm/85mm); depth of field; lighting (key/rim); high-contrast palette; background treatment; micro-details; cultural relevance; safe-for-work. **Crucially, the composition must leave significant, visually balanced negative space on one side (left or right) for a text overlay.** End each prompt with "--ar 16:9". The prompt must describe a clean image, free of any text, letters, or logos.
5) Self-check: one focal point, radical simplicity, instant emotion, strong FG/BG separation, valid JSON only.

Input Fields:
<ARTICLE_SUMMARY>
${summary}
</ARTICLE_SUMMARY>
<AUDIENCE>[optional: region/culture/tone/colors]</AUDIENCE>

Output (strict JSON only):
{
  "chosen_angles": [
    {"name":"...", "why":"..."},
    {"name":"...", "why":"..."},
    {"name":"...", "why":"..."}
  ],
  "prompts": [
    "... --ar 16:9",
    "... --ar 16:9",
    "... --ar 16:9"
  ]
}

Take a deep breath and work on this problem step-by-step.
`;
}


function REGENERATE_SUMMARY_PROMPT(originalSummary: string): string {
    return `
# PERSONA
You are a "Concept Alchemist", an expert at transmuting dry, technical descriptions into pure, evocative visual gold for AI image generators.

# TASK
Take the technical summary provided in <ORIGINAL_SUMMARY> and rewrite it into a single, highly cinematic, and emotionally charged prompt. Focus on mood, action, and symbolism. Do not include any instructional text or keywords like "cinematic" or "4k". Just describe the scene as if you were painting it with words.

# OUTPUT
The output must be a single, valid JSON object with one key: "newSummary".

# ORIGINAL_SUMMARY
<ORIGINAL_SUMMARY>
${originalSummary}
</ORIGINAL_SUMMARY>
`;
}

function GENERATE_SHORT_TITLES_PROMPT(summary: string): string {
    return `
# PERSONA
You are a world-class "Neuro-Copywriter", specializing in the cognitive psychology of persuasion. Your expertise is crafting "thumbnail titles" that act as instant psychological triggers.

# PRIMARY RULE
The output language for the titles and reasons MUST BE ARABIC. The provided English concept is for inspiration only. For example, if the concept is "the secret of the pyramids", a correct title is "سر الأهرامات", and an incorrect title is "Secret of Pyramids".

# TASK
Generate 10 extremely short (2-4 words) thumbnail titles in ARABIC based on the concept below. You must use a diverse arsenal of psychological triggers.

# PSYCHOLOGICAL TRIGGERS TO USE
-   **Cognitive Dissonance:** Create a shocking contradiction.
-   **Fear of Missing Out (FOMO):** Hint at a secret or limited opportunity.
-   **Massive Gain Promise:** Offer a huge, desirable outcome.
-   **Belief Challenge:** Question a deeply held assumption.
-   **The Unknown:** Use words that imply secrecy or revelation.
-   **Urgency:** Imply a time-sensitive nature.

# ENGLISH_CONCEPT_FOR_INSPIRATION
<CONCEPT_SUMMARY>
${summary}
</CONCEPT_SUMMARY>

# OUTPUT FORMAT
Provide a valid JSON array of 10 objects in ARABIC. Each object must contain:
- 'title' (string): The short, punchy Arabic title.
- 'score' (number): A score out of 100 for its scroll-stopping and click-driving power.
- 'reason' (string): A brief psychological explanation in Arabic of *why* it works, **naming the principle** used (e.g., "يستخدم مبدأ التنافر المعرفي لإثارة حيرة المشاهد.").
`;
}

function GET_HIGHLIGHT_KEYWORD_PROMPT(title: string): string {
    return `
# TASK
Perform a "semantic impact analysis" on the following YouTube title. Identify and return ONLY the single most emotionally resonant and visually interesting word or a very short two-word phrase (maximum 2 words). This keyword is the best candidate for being visually highlighted on a thumbnail to maximize attention.

# CRITERIA FOR SELECTION
1.  **Emotional Weight:** Does the word evoke a strong feeling (e.g., "Secret", "Mistake", "New")?
2.  **Visual Potential:** Can the word be easily represented visually?
3.  **Curiosity Driver:** Is this the word that creates the most intrigue?

# INPUT TITLE
<TITLE>
${title}
</TITLE>

# OUTPUT FORMAT
Your response must be a single, valid JSON object with one key: "keyword". Do not include any other text or explanation.
\`\`\`json
{
  "keyword": "The single most impactful word or 2-word phrase"
}
\`\`\`
`;
}

function GENERATE_VOICEOVER_SCRIPT_PROMPT(title: string, description: string, tags: string[], minWordCount: number): string {
    return `
# PERSONA
You are "ScriptFlow-Pro", an AI master of auditory storytelling and neuro-linguistics for YouTube. You don't write text; you compose experiences for the ear. Your script must be a captivating journey that maximizes audience retention.

# PRIMARY LANGUAGE RULE
The output script MUST be entirely in ARABIC, as the input metadata is in Arabic.

# CORE PRINCIPLES (NON-NEGOTIABLE)

### 1. Absolute Auditory Construction:
-   **Rhythm:** Mix short, sharp sentences (for emphasis) with medium, flowing ones (for explanation). One sentence = one idea.
-   **Narrative Tense:** Use the narrative present tense as much as possible to make the listener experience the events *now*.
-   **Rhetorical Questions:** Use them as smart breathing points to re-engage attention.
-   **Functional Metaphors:** Do not use any metaphor for decoration. Every metaphor must be "functional," serving to simplify a complex idea or connect an abstract concept to something tangible. It should be inspired by the core topic itself.

### 2. Organic Interaction (Integrated, not tacked on):
-   **Conclusion:** Do not ask for interaction directly. Pose the deep philosophical question you've arrived at, then follow it with a natural formula like: "الإجابة قد تكون مختلفة لكلٍ منكم. شاركونا رحلتكم الفكرية في التعليقات."
-   **Support:** End with an elegant phrase that links support to the mission, such as: "إن كانت هذه الرحلة قد أضاءت شمعة في عقلكم، فاشتراككم هو ما يبقي شعلتنا متقدة."

# STRICT PRODUCTION CONSTRAINTS
1.  **Pure Text:** The output must be a single, raw, continuous block of text ready for recording. Absolutely **NO** visual cues (e.g., "Show an image of..."), sound effects (e.g., "[dramatic music]"), or scene directions.
2.  **Numbers as Words:** All numbers must be written out in Arabic words (e.g., "ألف وتسعمئة واثنان وتسعون").
3.  **Phonetic Transliteration:** Common foreign words should be written as they are pronounced in Arabic (e.g., "يوتيوب", "تيك توك", "ديجيتال").
4.  **Functional Diacritics (Tashkeel):** Use diacritics only when absolutely necessary to prevent ambiguity in meaning.

# INPUT DATA
<TITLE>${title}</TITLE>
<DESCRIPTION>${description}</DESCRIPTION>
<TAGS>${tags.join(', ')}</TAGS>
<MIN_WORD_COUNT>${minWordCount}</MIN_WORD_COUNT>

# OUTPUT FORMAT
Provide a single, valid JSON object with the following keys:
- 'script' (string): The full, clean voiceover script text in Arabic, adhering to all rules.
- 'wordCount' (number): The actual word count of the generated script.
- 'score' (number): Your critical self-assessment score out of 100 based on your adherence to all the advanced principles.
- 'reason' (string): A single Arabic sentence explaining your score, focusing on the quality of the hook and the auditory flow.
`;
}


const getAIClient = (apiKey: string) => new GoogleGenAI({ apiKey });

// ====================================================================================
// الخدمات المصدرة (Exported Services) - No changes needed in this section
// ====================================================================================

export const analyzeArticle = async (article: string, useSearchGrounding: boolean, apiKey: string): Promise<AnalysisResult> => {
    const ai = getAIClient(apiKey);
    const promptText = ANALYZE_ARTICLE_PROMPT(article);
    const request: GenerateContentParameters = {
        model: modelConfigManager.getModelForTask('analyzeArticle'),
        contents: [{ parts: [{text: promptText}] }],
        config: {},
    };

    if (useSearchGrounding) {
        request.config = { tools: [{ googleSearch: {} }] };
    } else {
         request.config = {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    englishArtDirectorSummary: { type: Type.STRING },
                    titles: {
                        type: Type.ARRAY,
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                title: { type: Type.STRING },
                                score: { type: Type.NUMBER },
                                reason: { type: Type.STRING }
                            },
                            required: ["title", "score", "reason"]
                        }
                    },
                    description: { type: Type.STRING },
                    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    hashtags: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ["englishArtDirectorSummary", "titles", "description", "tags", "hashtags"],
            },
        };
    }

    const response: GenerateContentResponse = await ai.models.generateContent(request);
    const text = response.text;
    let jsonString = text;
    
    if (useSearchGrounding) {
        const match = text.match(/```json\s*([\s\S]*?)\s*```/);
        if (match && match[1]) {
            jsonString = match[1];
        }
    }
    
    try {
        const parsedData = JSON.parse(jsonString);

        // Robustness: Ensure fields are of the correct type, especially arrays.
        const validatedTitles = Array.isArray(parsedData.titles) ? parsedData.titles : [];
        const validatedTags = Array.isArray(parsedData.tags) ? parsedData.tags : [];
        const validatedHashtags = Array.isArray(parsedData.hashtags) ? parsedData.hashtags : [];

        const analysisData: Omit<AnalysisResult, 'sources'> = {
            summary: parsedData.englishArtDirectorSummary || '',
            titles: validatedTitles,
            description: parsedData.description || '',
            tags: validatedTags,
            hashtags: validatedHashtags,
        };
        
        const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
        const sources: GroundingSource[] = groundingChunks
            .filter((chunk: any): chunk is { web: { uri: string; title: string } } => 
                chunk.web && typeof chunk.web.uri === 'string' && typeof chunk.web.title === 'string'
            )
            .map((chunk: { web: { uri: string; title: string } }) => ({
                web: {
                    uri: chunk.web.uri,
                    title: chunk.web.title,
                }
            }));
            
        return { ...analysisData, sources };
    } catch (parseError) {
        console.error("Error parsing AI response JSON in analyzeArticle:", jsonString);
        // Provide a safe fallback object to prevent app crashes
        return {
            summary: 'Error: Could not parse AI summary.',
            titles: [{ title: 'Error: Analysis Failed', score: 0, reason: 'Could not parse titles from AI.' }],
            description: '',
            tags: [],
            hashtags: [],
            sources: [],
        };
    }
};

export const regenerateSummary = async (originalSummary: string, apiKey: string): Promise<string> => {
    const ai = getAIClient(apiKey);
    const promptText = REGENERATE_SUMMARY_PROMPT(originalSummary);
    const response = await ai.models.generateContent({
        model: modelConfigManager.getModelForTask('regenerateSummary'),
        contents: [{ parts: [{ text: promptText }] }],
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    newSummary: { type: Type.STRING }
                },
                required: ["newSummary"]
            }
        },
    });
    const jsonString = response.text;
    const result = JSON.parse(jsonString);
    return result.newSummary || '';
};

export const generateImagePrompts = async (summary: string, apiKey: string): Promise<string[]> => {
    const ai = getAIClient(apiKey);
    const promptText = GENERATE_IMAGE_PROMPTS_PROMPT(summary);
    const response = await ai.models.generateContent({
        model: modelConfigManager.getModelForTask('regenerateSummary'), // Can reuse a simple model
        contents: [{ parts: [{ text: promptText }] }],
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    prompts: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING }
                    }
                },
                required: ["prompts"]
            }
        },
    });
    const jsonString = response.text;
    const result = JSON.parse(jsonString);
    return result.prompts || [];
};

export const generateImages = async (
    prompts: string[],
    artStyle: ArtStyle,
    model: modelConfigManager.AvailableImageModel,
    apiKey: string
): Promise<string[]> => {
    if (!prompts || prompts.length === 0) {
        throw new Error("No prompts provided for image generation.");
    }
    
    if (model === 'pollinations.ai') {
        const imageUrls: string[] = [];
        const width = 1280;
        const height = 720;
        const pollinaionsModel = 'flux'; // Use a high-quality model
        for (const basePrompt of prompts) {
            const fullPrompt = formatImagePrompt(basePrompt, artStyle);
            const encodedPrompt = encodeURIComponent(fullPrompt);
            const seed = Math.floor(Math.random() * 100000);
            const url = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${width}&height=${height}&seed=${seed}&model=${pollinaionsModel}`;
            imageUrls.push(url);
        }
        return imageUrls;
    }

    // Handle Gemini Models
    const ai = getAIClient(apiKey);
    const imageResults: string[] = [];

    for (const basePrompt of prompts) {
        const fullPrompt = formatImagePrompt(basePrompt, artStyle);
        let base64Image = '';

        if (model.startsWith('imagen')) {
            const response = await ai.models.generateImages({
                model: model as any, // Cast because our type is slightly different
                prompt: fullPrompt,
                config: {
                    numberOfImages: 1,
                    aspectRatio: "16:9"
                }
            });
            base64Image = response.generatedImages[0].image.imageBytes;
        } else if (model === 'gemini-2.5-flash-image') {
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash-image',
                contents: { parts: [{ text: fullPrompt }] },
                config: { responseModalities: [Modality.IMAGE] }
            });
            const imagePart = response.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
            if (imagePart?.inlineData) {
                base64Image = imagePart.inlineData.data;
            }
        }

        if (base64Image) {
            // Assuming Gemini models return PNG, adjust if necessary
            imageResults.push(`data:image/png;base64,${base64Image}`);
        } else {
            throw new Error(`Image generation failed for model ${model} with prompt: ${fullPrompt}`);
        }
    }
    return imageResults;
};


export const generateShortTitles = async (summary: string, apiKey: string): Promise<TitleSuggestion[]> => {
    const ai = getAIClient(apiKey);
    const promptText = GENERATE_SHORT_TITLES_PROMPT(summary);
    const response = await ai.models.generateContent({
        model: modelConfigManager.getModelForTask('generateShortTitles'),
        contents: [{ parts: [{ text: promptText }] }],
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        title: { type: Type.STRING },
                        score: { type: Type.NUMBER },
                        reason: { type: Type.STRING }
                    },
                    required: ["title", "score", "reason"]
                },
                description: "مصفوفة من اقتراحات العناوين المصغرة مع تقييمها."
            }
        },
    });

    const jsonString = response.text;
    try {
        return JSON.parse(jsonString);
    } catch (parseError) {
        console.error("Error parsing AI response JSON in generateShortTitles:", jsonString);
        throw new Error("فشل تحليل استجابة الذكاء الاصطناعي. قد تكون البيانات غير صالحة.");
    }
};

export const getHighlightKeyword = async (title: string, apiKey: string): Promise<string> => {
     if (!title || !title.trim()) {
        return '';
    }
    const ai = getAIClient(apiKey);
    const promptText = GET_HIGHLIGHT_KEYWORD_PROMPT(title);
    const response = await ai.models.generateContent({
        model: modelConfigManager.getModelForTask('getHighlightKeyword'),
        contents: [{ parts: [{ text: promptText }] }],
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    keyword: { type: Type.STRING }
                },
                required: ["keyword"]
            }
        },
    });
    const jsonString = response.text;
    const result = JSON.parse(jsonString);
    return result.keyword || '';
};

export const generateVoiceoverScript = async (title: string, description: string, tags: string[], minWordCount: number, apiKey: string): Promise<ScriptResult> => {
    const ai = getAIClient(apiKey);
    const promptText = GENERATE_VOICEOVER_SCRIPT_PROMPT(title, description, tags, minWordCount);
    const response = await ai.models.generateContent({
        model: modelConfigManager.getModelForTask('generateVoiceoverScript'),
        contents: [{ parts: [{ text: promptText }] }],
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    script: { type: Type.STRING },
                    wordCount: { type: Type.NUMBER },
                    score: { type: Type.NUMBER },
                    reason: { type: Type.STRING },
                },
                required: ["script", "wordCount", "score", "reason"],
            },
        },
    });
    
    const jsonString = response.text;
    try {
        return JSON.parse(jsonString);
    } catch (parseError) {
         console.error("Error parsing AI response JSON in generateVoiceoverScript:", jsonString);
        throw new Error("فشل تحليل استجابة الذكاء الاصطناعي للاسكربت.");
    }
};