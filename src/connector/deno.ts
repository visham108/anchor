import { createHandler as create } from './server'

/** Filled in from .env.production when the bundle is made. Both are public. */
declare const ANCHOR_URL: string
declare const ANCHOR_KEY: string

export const createHandler = () => create({ url: ANCHOR_URL, apikey: ANCHOR_KEY })
