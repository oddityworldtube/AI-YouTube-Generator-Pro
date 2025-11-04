// context/AppContext.tsx
import React, { createContext, useState, useCallback, ReactNode } from 'react';
import { AppState, AppStep, ArtStyle, TextOptions, TitleSuggestion, ScriptResult, HistoryItem, AnalysisResult, BackgroundImage } from '../types';
import * as geminiService from '../services/geminiService';
import * as apiKeyManager from '../services/apiKeyManager';
import * as modelConfigManager from '../services/modelConfigManager';
import { useHistory } from '../hooks/useHistory';

const initialTextOptions: TextOptions = {
    text: '',
    position: { x: 0.5, y: 0.5 },
    align: 'center',
    font: 'Cairo',
    fontSize: 72,
    textColor: '#FFFFFF',
    strokeColor: '#000000',
    highlightedWords: [],
    highlightColor: '#FFFF00',
    highlightScale: 1.2,
    lineHeightScale: 1.2,
};

const initialState: AppState = {
    step: AppStep.Initial,
    article: '',
    isTrendingTopic: false,
    analysisResult: null,
    editedSummary: '',
    artStyle: 'Realistic',
    backgroundImages: [],
    selectedBackgroundImage: null,
    textOptions: initialTextOptions,
    shortTitles: [],
    scriptResult: null,
    minWordCount: '1000',
    activeScriptTitle: null,
    error: null,
};

interface AppContextType extends AppState {
    setState: (newState: Partial<AppState>) => void;
    setError: (error: string | null) => void;
    handleAnalyze: () => Promise<void>;
    handleRegenerateBackground: () => Promise<void>;
    handleRegenerateSummary: () => Promise<void>;
    handleGenerateShortTitles: (isAutomatic: boolean) => Promise<void>;
    handleGenerateScript: (title: string) => Promise<void>;
    handleTitleClick: (title: string, isSelection?: boolean, currentAnalysisResult?: AnalysisResult | null) => Promise<void>;
    handleReset: () => void;
    loadStateFromHistory: (historyItem: HistoryItem) => void;
    handleRegenerateSingleImage: (index: number, newModel: modelConfigManager.AvailableImageModel) => Promise<void>;
}

export const AppContext = createContext<AppContextType | undefined>(undefined);

// A helper function to wrap API calls with retry logic
async function withApiRetry<T>(apiCall: (apiKey: string) => Promise<T>): Promise<T> {
    const totalKeys = apiKeyManager.getApiKeys().length;
    if (totalKeys === 0) {
        throw new Error("لا يوجد مفتاح API. الرجاء إضافة مفتاح في الإعدادات.");
    }

    let lastError: Error | unknown = new Error("فشل غير متوقع في معالج API.");
    
    // Try each key once, starting from the current active one
    for (let i = 0; i < totalKeys; i++) {
        const currentApiKey = apiKeyManager.getActiveApiKey();
        if (!currentApiKey) {
            // This case should ideally not be reached if totalKeys > 0, but is a safeguard.
            apiKeyManager.switchToNextApiKey();
            continue; 
        }

        try {
            // Attempt the API call with the current key
            return await apiCall(currentApiKey);
        } catch (error) {
            console.warn(`API call failed with key ending in ...${currentApiKey.slice(-4)}.`, error);
            lastError = error; // Store the latest error

            // Switch to the next key for the next attempt in the loop
            apiKeyManager.switchToNextApiKey();
        }
    }

    // If the loop finishes, all keys have failed.
    console.error("All available API keys failed.", lastError);
    
    // Check if the last error was a quota error to provide a better message.
    if (lastError instanceof Error && (lastError.message.includes("RESOURCE_EXHAUSTED") || lastError.message.includes("429"))) {
         throw new Error("لقد تجاوزت الحصة المخصصة لجميع مفاتيح API. يرجى التحقق من خطتك أو إضافة مفتاح جديد.");
    }

    // Generic fallback error
    throw new Error("فشل طلب API مع جميع المفاتيح المتاحة. يرجى التحقق من المفاتيح أو المحاولة لاحقًا.");
}


export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [state, setState] = useState<AppState>(initialState);
    const { addHistoryItem } = useHistory();

    const updateState = useCallback((newState: Partial<AppState>) => {
        setState(prevState => ({ ...prevState, ...newState }));
    }, []);

    const setError = useCallback((error: string | null) => {
        updateState({ error });
    }, [updateState]);

    const handleReset = useCallback(() => {
        setState(initialState);
    }, []);

    const loadStateFromHistory = useCallback((historyItem: HistoryItem) => {
        const { article, analysisResult } = historyItem;
        handleReset();
        updateState({
            step: AppStep.StrategyReady,
            article,
            analysisResult,
            editedSummary: analysisResult.summary
        });
    }, [handleReset, updateState]);
    
    const handleTitleClick = useCallback(async (title: string, isSelection: boolean = true, currentAnalysisResult?: AnalysisResult | null) => {
        const analysisResultToUse = currentAnalysisResult || state.analysisResult;

        const newTextOptions = { ...state.textOptions, text: title, highlightedWords: [] };
        updateState({ textOptions: newTextOptions });
        
        if (!isSelection || !analysisResultToUse || !title.trim()) {
            return;
        }

        try {
            const highlight = await withApiRetry(apiKey => geminiService.getHighlightKeyword(title, apiKey));
            if (highlight) {
                updateState({
                    textOptions: { ...newTextOptions, highlightedWords: [highlight] }
                });
            }
        } catch (err) {
            console.error("Failed to get highlight keyword:", err);
            const errorMessage = err instanceof Error ? err.message : 'حدث خطأ غير معروف.';
            setError(`فشل تحديد الكلمة المميزة: ${errorMessage}`);
        }
    }, [state.analysisResult, state.textOptions, updateState, setError]);

    const handleAnalyze = useCallback(async () => {
        if (!state.article.trim()) {
            setError('الرجاء إدخال نص المقال أولاً.');
            return;
        }
        if (!apiKeyManager.hasApiKeys()) {
            setError("لا يوجد مفتاح API. الرجاء إضافة مفتاح في الإعدادات.");
            return;
        }
        
        updateState({
            step: AppStep.Analyzing,
            error: null,
            analysisResult: null,
            backgroundImages: [],
            selectedBackgroundImage: null,
            shortTitles: [],
            scriptResult: null,
        });

        try {
            const result = await withApiRetry(apiKey => geminiService.analyzeArticle(state.article, state.isTrendingTopic, apiKey));
            
            updateState({ analysisResult: result, editedSummary: result.summary });
            addHistoryItem(state.article, result);

            const initialTitle = result.titles[0]?.title || '';
            await handleTitleClick(initialTitle, true, result); 
            
            updateState({ step: AppStep.GeneratingBackground });

            try {
                const imagePrompts = await withApiRetry(apiKey => geminiService.generateImagePrompts(result.summary, apiKey));
                const imageModel = modelConfigManager.getModelForTask('generateImage');
                const imageUrls = await withApiRetry(apiKey => geminiService.generateImages(imagePrompts, state.artStyle, imageModel, apiKey));
                
                const newBackgroundImages: BackgroundImage[] = imageUrls.map((url, i) => ({
                    src: url,
                    prompt: imagePrompts[i],
                    model: imageModel,
                }));

                updateState({
                    backgroundImages: newBackgroundImages,
                    selectedBackgroundImage: newBackgroundImages[0] || null,
                    step: AppStep.ImageReady,
                });
            } catch (imgErr) {
                 console.error(imgErr);
                 const errorMessage = imgErr instanceof Error ? imgErr.message : 'حدث خطأ غير معروف أثناء إنشاء الصورة.';
                 setError(errorMessage);
                 updateState({ step: AppStep.StrategyReady });
            }
        } catch (err) {
            console.error(err);
            const errorMessage = err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل النص. الرجاء المحاولة مرة أخرى.';
            setError(errorMessage);
            updateState({ step: AppStep.Initial });
        }
    }, [state.article, state.artStyle, state.isTrendingTopic, addHistoryItem, updateState, setError, handleTitleClick]);
    
    const handleRegenerateBackground = useCallback(async () => {
        if (!state.editedSummary) return;
        setError(null);
        updateState({ step: AppStep.GeneratingBackground, backgroundImages: [], selectedBackgroundImage: null });
        try {
            const imagePrompts = await withApiRetry(apiKey => geminiService.generateImagePrompts(state.editedSummary, apiKey));
            const imageModel = modelConfigManager.getModelForTask('generateImage');
            const imageUrls = await withApiRetry(apiKey => geminiService.generateImages(imagePrompts, state.artStyle, imageModel, apiKey));
            
            const newBackgroundImages: BackgroundImage[] = imageUrls.map((url, i) => ({
                src: url,
                prompt: imagePrompts[i],
                model: imageModel,
            }));

            updateState({ 
                backgroundImages: newBackgroundImages, 
                selectedBackgroundImage: newBackgroundImages[0] || null,
                step: AppStep.ImageReady 
            });
        } catch (err) {
            console.error(err);
            const errorMessage = err instanceof Error ? err.message : 'خطأ غير معروف في إعادة توليد الصورة.';
            setError(errorMessage);
            updateState({ step: AppStep.StrategyReady });
        }
    }, [state.editedSummary, state.artStyle, updateState, setError]);
    
    const handleRegenerateSingleImage = useCallback(async (index: number, newModel: modelConfigManager.AvailableImageModel) => {
        const targetImage = state.backgroundImages[index];
        if (!targetImage) return;

        setError(null);
        
        let finalImageUrl: string;
        let finalModel = newModel;

        try {
            // First attempt with the selected model
            const imageUrls = await withApiRetry(apiKey => geminiService.generateImages([targetImage.prompt], state.artStyle, newModel, apiKey));
            finalImageUrl = imageUrls[0];
        } catch (err) {
            console.warn(`Failed to generate image with ${newModel}. Error:`, err);
            
            // Fallback logic
            if (newModel !== 'pollinations.ai') {
                setError(`فشل النموذج ${newModel}. يتم التبديل إلى pollinations.ai كخيار احتياطي.`);
                finalModel = 'pollinations.ai';
                try {
                    // No need for withApiRetry with pollinations
                    const imageUrls = await geminiService.generateImages([targetImage.prompt], state.artStyle, finalModel, '');
                    finalImageUrl = imageUrls[0];
                } catch (fallbackErr) {
                    const errorMessage = fallbackErr instanceof Error ? fallbackErr.message : 'فشل النموذج الاحتياطي أيضًا.';
                    setError(errorMessage);
                    return; // Stop execution if fallback fails
                }
            } else {
                 const errorMessage = err instanceof Error ? err.message : 'فشل توليد الصورة.';
                 setError(errorMessage);
                 return;
            }
        }

        if (finalImageUrl) {
            const updatedImages = [...state.backgroundImages];
            updatedImages[index] = { ...targetImage, src: finalImageUrl, model: finalModel };
            
            // If the selected image was the one being updated, update it too
            const newSelectedImage = state.selectedBackgroundImage?.prompt === targetImage.prompt ? updatedImages[index] : state.selectedBackgroundImage;
            
            updateState({ backgroundImages: updatedImages, selectedBackgroundImage: newSelectedImage });
        }
    }, [state.backgroundImages, state.artStyle, state.selectedBackgroundImage, updateState, setError]);


    const handleRegenerateSummary = useCallback(async () => {
        if (!state.analysisResult?.summary) return;
        setError(null);
        try {
            const newSummary = await withApiRetry(apiKey => geminiService.regenerateSummary(state.analysisResult!.summary, apiKey));
            updateState({ editedSummary: newSummary });
        } catch(err) {
            console.error(err);
            const errorMessage = err instanceof Error ? err.message : 'خطأ غير معروف في إعادة صياغة الوصف.';
            setError(errorMessage);
        }
    }, [state.analysisResult, updateState, setError]);

    const handleGenerateShortTitles = useCallback(async (isAutomatic = false) => {
        if (!state.analysisResult?.summary) return;
        if(!isAutomatic) updateState({ shortTitles: [] });
        
        try {
            const titles = await withApiRetry(apiKey => geminiService.generateShortTitles(state.analysisResult!.summary, apiKey));
            updateState({ shortTitles: titles || [] });
            if (isAutomatic && titles && titles.length > 0) {
                 await handleTitleClick(titles[0].title, true, state.analysisResult);
            }
        } catch (err) {
            setError('خطأ في توليد العناوين القصيرة.');
        }
    }, [state.analysisResult, updateState, setError, handleTitleClick]);

    const handleGenerateScript = useCallback(async (title: string) => {
        if (!state.analysisResult) return;
        updateState({ scriptResult: null, activeScriptTitle: title, error: null });
        try {
            const wordCount = parseInt(state.minWordCount, 10);
            if(isNaN(wordCount) || wordCount <= 0) {
                setError("الرجاء إدخال عدد كلمات صالح.");
                return;
            }
            const result = await withApiRetry(apiKey => geminiService.generateVoiceoverScript(title, state.analysisResult!.description, state.analysisResult!.tags, wordCount, apiKey));
            updateState({ scriptResult: result });
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'فشل توليد الاسكربت.';
            setError(errorMessage);
        }
    }, [state.analysisResult, state.minWordCount, updateState, setError]);
    
    const value = {
        ...state,
        setState: updateState,
        setError,
        handleAnalyze,
        handleRegenerateBackground,
        handleRegenerateSummary,
        handleGenerateShortTitles,
        handleGenerateScript,
        handleTitleClick,
        handleReset,
        loadStateFromHistory,
        handleRegenerateSingleImage,
    };

    return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};