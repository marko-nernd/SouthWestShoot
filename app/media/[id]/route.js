import { platformRequest } from '../../../lib/next-api.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=platformRequest;
export const HEAD=platformRequest;
