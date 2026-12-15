import { connectDrawingInput } from '@pkgs/device-capacitor-client-ts/wall-drawing-input';

const disconnect = connectDrawingInput(document);
if (import.meta.hot && disconnect) import.meta.hot.dispose(disconnect);
