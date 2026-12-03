// Types for the `#laya-ts` subpath import (package.json `imports`). It resolves to the vendored
// laya-ts, which compiles under its own tsconfig.vendor.json; this stand-in keeps the main program from
// type-checking the byte-identical vendor sources under the package's stricter options.
import type { LayaPredictor } from '../src/providers/laya';

export declare const Agent: { load(modelDir: string, opts: { device?: string }): Promise<LayaPredictor> };
