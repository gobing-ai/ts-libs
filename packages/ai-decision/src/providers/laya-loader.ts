/**
 * Agent loading seam for the `laya-local` provider (task 0131). The provider owns *when* an agent is
 * loaded (lazily, on the first ask) and this module owns *how*: the default loader checks the
 * optional `onnxruntime-node` peer and then imports the vendored laya-ts tree.
 *
 * Both imports use a widened `string` specifier on purpose. A literal specifier would make `tsc`
 * resolve `onnxruntime-node` (an optional peer that is absent in most installs) and the vendored
 * tree (excluded from the package `tsconfig`) at build time. Verified on Bun 1.4.3: the relative
 * `../vendor/laya-ts/index.js` specifier loads the sibling `index.ts` under `bun test` and the
 * emitted `index.js` after build.
 */

import { DecisionConfigError } from '../contract/errors';
import type { LayaPredictor } from './laya';

/** The inference device laya-ts accepts; `cpu` is the default (CUDA is opt-in). */
export type LayaDevice = 'cpu' | 'cuda';

/** Load a laya-ts agent from an exported ONNX model directory. Injectable so tests never load ONNX. */
export type LayaAgentLoader = (modelDir: string, opts: { device: LayaDevice }) => Promise<LayaPredictor>;

/** The one vendored surface the loader uses: `Agent.load` (`laya-ts/src/agent.ts:1000`). */
export type LayaVendorModule = {
    Agent: { load(modelDir: string, opts: { device?: string }): Promise<LayaPredictor> };
};

/**
 * Run the one vendored call and classify its failure (R3): whatever `Agent.load` throws — a corrupt
 * file, a missing native binding — is a configuration problem, never a raw file or import error, so
 * `DecisionHub` reports `no-backend` and the chain advances. Split from the default loader so the
 * mapping is reachable in a workspace without `onnxruntime-node`.
 */
export async function loadVendoredAgent(
    vendor: LayaVendorModule,
    modelDir: string,
    opts: { device: LayaDevice },
): Promise<LayaPredictor> {
    try {
        return await vendor.Agent.load(modelDir, { device: opts.device });
    } catch (cause) {
        throw new DecisionConfigError(
            `laya-local: failed to load a laya model from '${modelDir}': ${cause instanceof Error ? cause.message : String(cause)}`,
            'LAYA_MODEL_DIR',
            { cause },
        );
    }
}

/**
 * Default {@link LayaAgentLoader}: import the optional `onnxruntime-node` peer, then the vendored
 * laya-ts, and let it load `modelDir`. A missing runtime is a configuration problem too, so it
 * rejects with {@link DecisionConfigError} naming the peer.
 */
export const defaultLayaAgentLoader: LayaAgentLoader = async (modelDir, opts) => {
    const ortSpec: string = 'onnxruntime-node';
    try {
        await import(ortSpec);
    } catch (cause) {
        throw new DecisionConfigError(
            `laya-local: onnxruntime-node is not installed — install the optional peer 'onnxruntime-node' to load a model directory ('${modelDir}')`,
            'onnxruntime-node',
            { cause },
        );
    }

    const vendorSpec: string = '../vendor/laya-ts/index.js';
    const vendor = (await import(vendorSpec)) as LayaVendorModule;
    return await loadVendoredAgent(vendor, modelDir, opts);
};
