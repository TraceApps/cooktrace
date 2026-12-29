/**
 * import-language.js: what every AI that reads a recipe in is told about its
 * language (TraceApps/cooktrace#127). Nothing said it before, and a model may
 * then write the recipe in the language of its instructions, English. Used by
 * the server's web page fallback and by the app's picture, file, PDF and
 * cookbook imports.
 *
 * Said twice, in the rules and beside the recipe itself: a small local model
 * that wrote every import in English still did now and then with one of them.
 * Kept short: a longer rule, with one for units, made a small local model leave
 * out ingredients. And never "don't translate": the same model then wrote
 * English recipes in Spanish.
 */
export const KEEP_LANGUAGE = "Copy the recipe's words as they are written, in the same language.";
