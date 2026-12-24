import ts from 'typescript';
import { collect } from './platform-syntax';

const SOUND_SHARED = '@platform/sounds-shared/';
const SOUND_PLAYBACK_MODULE =
  /^(sound-id|sound-urls|sound-volumes|sound-layers|sound-engine|sound-presets|sounds\.generated|feedback-decision|sound-evidence|manifest|chess-sound-urls|web-audio-[a-z-]+|[a-z-]*audio-playback-port|play-from-start|safe-audio-play)$/;
const RAW_SOUND_ASSET_IMPORT =
  /(?:\.(?:mp3|wav|ogg|flac|m4a|opus)|(?:^|\/)sounds\.(?:yaml|lock\.json|schema\.json))(?:\?.*)?$/i;
const SOUND_PLAYBACK_NAMES: ReadonlySet<string> = new Set([
  'useSoundEngine',
  'useOptionalSoundEngine',
  'useSound',
  'createAudioPlayer',
  'createAudioPlayerStatus',
  'createPlayFromStartHandles',
  'useAudioPlaybackPort',
  'warmAudioPlayers',
  'SoundEngineProvider',
  'AudioPlaybackProvider',
  'useSoundsPreference',
  'useOptionalSoundsPreference',
  'SoundsPreferenceProvider',
  'useOptionalAudioPlaybackPort',
]);

function importsSoundPlayback(declaration: ts.ImportDeclaration): boolean {
  const from = ts.isStringLiteral(declaration.moduleSpecifier)
    ? declaration.moduleSpecifier.text
    : '';
  const clause = declaration.importClause;
  if (
    (!from.startsWith(SOUND_SHARED) &&
      !from.startsWith('@platform/sounds-client/')) ||
    clause === undefined ||
    clause.isTypeOnly
  )
    return false;
  if (
    from.startsWith(SOUND_SHARED) &&
    SOUND_PLAYBACK_MODULE.test(from.slice(SOUND_SHARED.length))
  )
    return true;
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return false;
  return named.elements.some(
    (element) =>
      !element.isTypeOnly &&
      SOUND_PLAYBACK_NAMES.has((element.propertyName ?? element.name).text)
  );
}

export function soundPlaybackImports(
  source: ts.SourceFile
): readonly ts.Node[] {
  return collect(
    source,
    (node) => ts.isImportDeclaration(node) && importsSoundPlayback(node)
  );
}

export function rawSoundAssetsOrConstructors(
  source: ts.SourceFile
): readonly ts.Node[] {
  return collect(source, (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      RAW_SOUND_ASSET_IMPORT.test(node.moduleSpecifier.text)
    ) {
      return true;
    }
    return (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'Audio'
    );
  });
}
