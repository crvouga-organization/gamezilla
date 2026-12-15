import { connectDrawingInput } from '@pkgs/device-capacitor-client-ts/wall-capacitor';

const disconnect = connectDrawingInput();
if (import.meta.hot && disconnect) import.meta.hot.dispose(disconnect);
