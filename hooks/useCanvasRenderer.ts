// hooks/useCanvasRenderer.ts
import { useState, useEffect } from 'react';
import { TextOptions } from '../types';
import { useDebounce } from './useDebounce';

const PROXIES = [
    { prefix: 'https://proxy.cors.sh/', requiresEncode: false },
    { prefix: 'https://api.allorigins.win/raw?url=', requiresEncode: true },
    { prefix: 'https://api.codetabs.com/v1/proxy?quest=', requiresEncode: false },
];

async function fetchWithProxyFallbacks(imageUrl: string): Promise<Response> {
    let lastError: Error | undefined;
    for (const proxy of PROXIES) {
        const finalUrl = proxy.requiresEncode 
            ? `${proxy.prefix}${encodeURIComponent(imageUrl)}`
            : `${proxy.prefix}${imageUrl}`;
            
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

            const response = await fetch(finalUrl, { signal: controller.signal });
            clearTimeout(timeoutId);

            // FIX: Check content-type header to ensure we received an image
            const contentType = response.headers.get('content-type');
            if (response.ok && contentType && contentType.startsWith('image/')) {
                console.log(`Successfully fetched image with proxy: ${proxy.prefix}`);
                return response;
            }
            
            // Provide more specific error messages
            if (!response.ok) {
                lastError = new Error(`Proxy fetch failed with status: ${response.status} ${response.statusText}`);
                console.warn(`Proxy ${proxy.prefix} returned status ${response.status}`);
            } else {
                lastError = new Error(`Proxy returned non-image content-type: '${contentType}'`);
                console.warn(`Proxy ${proxy.prefix} returned non-image content-type: ${contentType}`);
            }

        } catch (error) {
            if (error instanceof Error) {
                 lastError = error;
            } else {
                 lastError = new Error('Unknown fetch error');
            }
            console.warn(`Proxy ${proxy.prefix} failed to fetch.`, lastError.message);
        }
    }
    throw lastError || new Error('All image fetching proxies failed.');
}


const drawTextOnImageInternal = (backgroundImageSrc: string, options: TextOptions): Promise<string> => {
    return new Promise(async (resolve, reject) => {
        const { text, position, align, font, fontSize, textColor, strokeColor, highlightedWords, highlightColor, highlightScale, lineHeightScale } = options;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return reject(new Error('Could not get canvas context'));
        }

        const img = new Image();
        // FIX: Set crossOrigin to 'Anonymous' to prevent canvas tainting with external images.
        // This is crucial for allowing the canvas to be exported with toDataURL().
        img.crossOrigin = 'Anonymous';
        let objectUrl: string | null = null;

        const cleanup = () => {
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };

        img.onload = () => {
            const canvasWidth = 1280;
            const canvasHeight = 720;
            canvas.width = canvasWidth;
            canvas.height = canvasHeight;
            
            if (backgroundImageSrc.startsWith('https://image.pollinations.ai')) {
                const sourceCropHeight = img.height * 0.90;
                ctx.drawImage(img, 0, 0, img.width, sourceCropHeight, 0, 0, canvasWidth, canvasHeight);
            } else {
                ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, canvasWidth, canvasHeight);
            }

            ctx.textBaseline = 'middle';
            
            const maxWidth = canvasWidth * 0.9;
            const initialLines = text.split('\n');
            const finalLines: string[] = [];
            const spaceWidth = fontSize * 0.2;
            
            const isWordHighlighted = (word: string): boolean => {
                if (!highlightedWords || highlightedWords.length === 0) return false;
                const lowerWord = word.toLowerCase().trim().replace(/[.,!?:;]$/, '');
                return highlightedWords.some(hw => lowerWord.includes(hw.toLowerCase().trim()));
            };

            initialLines.forEach(line => {
                const words = line.split(' ').filter(w => w);
                if (words.length === 0) return;

                let currentLineWords: string[] = [];
                let currentLineWidth = 0;

                for (const word of words) {
                    const isHighlighted = isWordHighlighted(word);
                    const currentFontSize = isHighlighted ? fontSize * highlightScale : fontSize;
                    ctx.font = `900 ${currentFontSize}px ${font}`;
                    const wordWidth = ctx.measureText(word).width;

                    const testWidth = currentLineWidth + (currentLineWords.length > 0 ? spaceWidth : 0) + wordWidth;

                    if (testWidth > maxWidth) {
                        finalLines.push(currentLineWords.join(' '));
                        currentLineWords = [word];
                        currentLineWidth = wordWidth;
                    } else {
                        currentLineWords.push(word);
                        currentLineWidth = testWidth;
                    }
                }
                finalLines.push(currentLineWords.join(' '));
            });

            const lineHeight = fontSize * lineHeightScale;
            const totalTextHeight = (finalLines.length * lineHeight) - (lineHeight - fontSize);
            const startX = position.x * canvasWidth;
            let startY = (position.y * canvasHeight) - totalTextHeight / 2 + lineHeight / 2;

            finalLines.forEach((line) => {
                const words = line.split(' ').filter(w => w.length > 0);
                
                const getRenderedLineWidth = (lineWords: string[]): number => {
                    let totalWidth = 0;
                    lineWords.forEach((word, index) => {
                        const isHighlighted = isWordHighlighted(word);
                        const currentFontSize = isHighlighted ? fontSize * highlightScale : fontSize;
                        ctx.font = `900 ${currentFontSize}px ${font}`;
                        totalWidth += ctx.measureText(word).width;
                        if (index < lineWords.length - 1) {
                            totalWidth += spaceWidth;
                        }
                    });
                    return totalWidth;
                };

                const lineWidth = getRenderedLineWidth(words);
                
                let lineDrawStartX: number;
                
                if (align === 'right') {
                    lineDrawStartX = startX;
                } else if (align === 'center') {
                    lineDrawStartX = startX - lineWidth / 2;
                } else { // align === 'left'
                    lineDrawStartX = startX;
                }

                ctx.textAlign = 'left';
                let currentX = lineDrawStartX;

                for (const word of words) {
                    const isHighlighted = isWordHighlighted(word);
                    const currentFontSize = isHighlighted ? fontSize * highlightScale : fontSize;
                    ctx.font = `900 ${currentFontSize}px ${font}`;
                    const yOffset = (fontSize - currentFontSize) / 2;
                    const wordWidth = ctx.measureText(word).width;
                    
                    ctx.fillStyle = isHighlighted ? highlightColor : textColor;
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = currentFontSize / 8;
                    
                    ctx.strokeText(word, currentX, startY - yOffset);
                    ctx.fillText(word, currentX, startY - yOffset);
                    
                    currentX += wordWidth + spaceWidth;
                }
                 startY += lineHeight;
            });

            resolve(canvas.toDataURL('image/png'));
            cleanup();
        };

        img.onerror = (e) => {
            console.error("Image load error:", e);
            reject(new Error(`Failed to load background image.`));
            cleanup();
        };

        try {
            // Only use the proxy and blob logic for pollinations.ai URLs
            if (backgroundImageSrc.startsWith('https://image.pollinations.ai')) {
                 const response = await fetchWithProxyFallbacks(backgroundImageSrc);
                 const blob = await response.blob();
                 objectUrl = URL.createObjectURL(blob);
                 img.src = objectUrl;
            } else {
                // For data URLs (from Gemini) or other direct links
                img.src = backgroundImageSrc;
            }
        } catch (error) {
            console.error("Error fetching or processing image after trying all proxies:", error);
            reject(new Error(`Failed to fetch background image: ${error instanceof Error ? error.message : 'All proxies failed'}`));
        }
    });
};

export function useCanvasRenderer(
    backgroundImageSrc: string | null,
    textOptions: TextOptions,
    debounceDelay: number = 150
) {
    const [finalImage, setFinalImage] = useState<string | null>(null);
    const [isRendering, setIsRendering] = useState<boolean>(false);
    
    const debouncedTextOptions = useDebounce(textOptions, debounceDelay);

    useEffect(() => {
        if (!backgroundImageSrc) {
            setFinalImage(null);
            return;
        }

        if (!debouncedTextOptions.text) {
             let isCancelled = false;
             drawTextOnImageInternal(backgroundImageSrc, { ...debouncedTextOptions, text: ' ' }) // Pass dummy text to trigger render
                .then(dataUrl => {
                    if (!isCancelled) setFinalImage(dataUrl);
                }).catch(err => {
                     console.error("Canvas rendering error (no text):", err);
                    if (!isCancelled) setFinalImage(backgroundImageSrc); // fallback
                });
            return () => { isCancelled = true; };
        }

        let isCancelled = false;
        setIsRendering(true);

        drawTextOnImageInternal(backgroundImageSrc, debouncedTextOptions)
            .then(dataUrl => {
                if (!isCancelled) {
                    setFinalImage(dataUrl);
                }
            })
            .catch(err => {
                console.error("Canvas rendering error:", err);
                if (!isCancelled) {
                    // Fallback to background image on error
                    setFinalImage(backgroundImageSrc);
                }
            })
            .finally(() => {
                if (!isCancelled) {
                    setIsRendering(false);
                }
            });
        
        return () => {
            isCancelled = true;
        };

    }, [backgroundImageSrc, debouncedTextOptions]);

    return { finalImage, isRendering };
}