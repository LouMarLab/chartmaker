/**
 * Analysis worker entry: serves the composed `EngineApi` (data-engine + checks + rebalance, or the stand-in until
 * they are integrated) over the typed postMessage RPC. Uploaded rows live only in this worker's memory.
 */
import { exposeApi, type Endpoint } from '../integration/rpc';
import { composeEngine } from './composeEngine';

exposeApi(self as unknown as Endpoint, composeEngine());
