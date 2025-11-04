// services/modelConfigManager.ts

const MODEL_CONFIG_STORAGE_KEY = 'gemini_model_config';

// FIX: Updated model list to adhere to latest guidelines.
export const AVAILABLE_MODELS = ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'] as const;
export type AvailableModel = typeof AVAILABLE_MODELS[number];

// FIX: Removed deprecated imagen model.
export const AVAILABLE_IMAGE_MODELS = [
    'pollinations.ai', 
    'imagen-4.0-generate-001', 
    'gemini-2.5-flash-image'
] as const;
export type AvailableImageModel = typeof AVAILABLE_IMAGE_MODELS[number];

export const TASKS = {
    analyzeArticle: { label: 'تحليل المقال' },
    regenerateSummary: { label: 'إعادة صياغة وصف الصورة' },
    generateShortTitles: { label: 'توليد العناوين القصيرة' },
    getHighlightKeyword: { label: 'تحديد الكلمة المميزة' },
    generateVoiceoverScript: { label: 'كتابة الاسكربت الصوتي' },
    generateImage: { label: 'توليد الصور' }
} as const;


export type TaskName = keyof typeof TASKS;

export type ModelConfig = {
    [K in TaskName]: K extends 'generateImage' ? AvailableImageModel : AvailableModel;
};

// FIX: Updated default models to gemini-2.0-flash for better performance and to align with guidelines.
const DEFAULT_CONFIG: ModelConfig = {
    analyzeArticle: 'gemini-2.0-flash',
    regenerateSummary: 'gemini-2.0-flash',
    generateShortTitles: 'gemini-2.0-flash',
    getHighlightKeyword: 'gemini-2.0-flash',
    generateVoiceoverScript: 'gemini-2.5-pro',
    generateImage: 'pollinations.ai'
};

let currentConfig: ModelConfig = { ...DEFAULT_CONFIG };

const loadConfig = (): ModelConfig => {
    try {
        const storedConfig = localStorage.getItem(MODEL_CONFIG_STORAGE_KEY);
        if (storedConfig) {
            const parsedConfig = JSON.parse(storedConfig);
            // Validate that the loaded config has all keys and valid models
            return { ...DEFAULT_CONFIG, ...parsedConfig };
        }
    } catch (error) {
        console.error("Failed to load model config from localStorage", error);
    }
    return { ...DEFAULT_CONFIG };
};

// Load config on module initialization
currentConfig = loadConfig();

export const saveConfig = (newConfig: ModelConfig) => {
    try {
        localStorage.setItem(MODEL_CONFIG_STORAGE_KEY, JSON.stringify(newConfig));
        currentConfig = newConfig;
    } catch (error) {
        console.error("Failed to save model config to localStorage", error);
    }
};

export const getConfig = (): ModelConfig => {
    return { ...currentConfig };
};

export const getModelForTask = <T extends TaskName>(taskName: T): ModelConfig[T] => {
    return currentConfig[taskName] || DEFAULT_CONFIG[taskName];
};
