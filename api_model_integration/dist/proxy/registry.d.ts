import { ApiFormat, HermesApiMode } from '../hermes/providerRegistry';
import type { ToolSchemas } from './translators/utils';
import { type ArtifactContext } from './artifactMetadata';
export interface TranslatorModule {
    [key: string]: unknown;
}
export interface ProviderHeaders {
    'Content-Type': string;
    [key: string]: string | undefined;
}
export declare function getTranslator(provider: string, apiFormat?: ApiFormat, apiUrl?: string, apiMode?: HermesApiMode): TranslatorModule;
export declare function translateRequest(provider: string, body: unknown, modelName: string, apiFormat?: ApiFormat, stateKey?: string, apiUrl?: string, apiMode?: HermesApiMode): unknown;
export declare function translateResponse(provider: string, response: unknown, stateKey: string, apiFormat?: ApiFormat, toolSchemas?: ToolSchemas, artifactContext?: ArtifactContext, apiUrl?: string, apiMode?: HermesApiMode): unknown;
export declare function translateStreamChunk(provider: string, chunk: unknown, stateKey: string, apiFormat?: ApiFormat, streamKey?: string, toolSchemas?: ToolSchemas, artifactContext?: ArtifactContext, apiUrl?: string, apiMode?: HermesApiMode): unknown;
export declare function getProviderHeaders(provider: string, apiKey?: string, apiFormat?: ApiFormat, apiUrl?: string): ProviderHeaders;
export declare function getProviderUrl(baseUrl: string, modelName: string, isStream: boolean, translator: TranslatorModule | null): string;
//# sourceMappingURL=registry.d.ts.map