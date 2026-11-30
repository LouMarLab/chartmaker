/**
 * Analysis worker entry: serves the composed `EngineApi` (data-engine + checks + rebalance) over the data-engine's
 * typed postMessage RPC. Uploaded rows live only in this worker's memory.
 */
import { exposeApi, type MessageEndpoint } from '@chartmaker/data-engine';
import { composeEngine } from './composeEngine';

exposeApi(self as unknown as MessageEndpoint, composeEngine());
