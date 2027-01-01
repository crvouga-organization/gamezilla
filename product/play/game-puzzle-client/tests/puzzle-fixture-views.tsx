import {
  PuzzlePackStageScreenView,
  type PuzzlePackStageScreenViewProps,
} from '@product/game-puzzle-client/puzzle-pack-stage-screen-view';
import {
  PuzzlePacksHomeScreenView,
  type PuzzlePacksHomeScreenViewProps,
} from '@product/game-puzzle-client/puzzle-packs-home-screen-view';
import {
  ContentPublicationControlsView,
  type ContentPublicationControlsViewProps,
} from '@product/puzzle-publication-client/content-publication-controls-view';
import {
  ContentAuthorScreenView,
  type ContentAuthorScreenViewProps,
} from '@product/puzzle-workspace-client/content-author-screen-view';
export function attemptView(state: PuzzlePackStageScreenViewProps) {
  return (
    <PuzzlePackStageScreenView
      status={state.status}
      prompt={state.prompt}
      denial={state.denial}
      place={state.place}
      onOpen={state.onOpen}
      attempt={state.attempt}
      pack={state.pack}
      playtest={state.playtest}
      saving={state.saving}
      changeError={state.changeError}
      complete={state.complete}
      hintsUsed={state.hintsUsed}
      hintUnavailable={state.hintUnavailable}
      moveTarget={state.moveTarget}
      scorecard={state.scorecard}
      daily={state.daily}
      packComplete={state.packComplete}
      solvedBefore={state.solvedBefore}
      rulesChanged={state.rulesChanged}
      unopenable={state.unopenable}
      unreadable={state.unreadable}
      player={state.player}
      controls={state.controls}
      replay={state.replay}
      next={state.next}
      support={state.support}
      wayOn={state.wayOn}
      keptPositions={state.keptPositions}
      figures={state.figures}
      figuresPlacement={state.figuresPlacement}
      confirms={state.confirms}
      spectating={state.spectating}
      onRetryChange={state.onRetryChange}
      onNextPack={state.onNextPack}
      onOpenPack={state.onOpenPack}
      onReturnToLibrary={state.onReturnToLibrary}
    />
  );
}
export function authorView(state: ContentAuthorScreenViewProps) {
  return (
    <ContentAuthorScreenView
      status={state.status}
      denial={state.denial}
      documentId={state.documentId}
      draftId={state.draftId}
      kind={state.kind}
      body={state.body}
      save={state.save}
      conflicted={state.conflicted}
      metadataDisabled={state.metadataDisabled}
      disabled={state.disabled}
      place={state.place}
      onOpen={state.onOpen}
      standing={state.standing}
      playable={state.playable}
      previewable={state.previewable}
      recovery={state.recovery}
      copies={state.copies}
      history={state.history}
      stage={state.stage}
      preview={state.preview}
      publication={state.publication}
      keptCopies={state.keptCopies}
      refusal={state.refusal}
      refused={state.refused}
      confirms={state.confirms}
      onChangeBody={state.onChangeBody}
      onSaveAgain={state.onSaveAgain}
      onOpenWaiting={state.onOpenWaiting}
      onViewPublication={state.onViewPublication}
      onReturnToLibrary={state.onReturnToLibrary}
      onLeave={state.onLeave}
    />
  );
}
export function publicationView(state: ContentPublicationControlsViewProps) {
  return (
    <ContentPublicationControlsView
      kind={state.kind}
      validation={state.validation}
      validationMessage={state.validationMessage}
      proven={state.proven}
      waitingOn={state.waitingOn}
      packGap={state.packGap}
      onReturnWithoutCopy={state.onReturnWithoutCopy}
      pending={state.pending}
      copyState={state.copyState}
      publishDenial={state.publishDenial}
      published={state.published}
      disabled={state.disabled}
      onValidate={state.onValidate}
      onPublish={state.onPublish}
      onViewPublication={state.onViewPublication}
      onWithdraw={state.onWithdraw}
      before={state.before}
      onOpenWaiting={state.onOpenWaiting}
      playable={state.playable}
      onFix={state.onFix}
      refused={state.refused}
      fixTarget={state.fixTarget}
      refusalIssue={state.refusalIssue}
    />
  );
}
export function libraryView(state: PuzzlePacksHomeScreenViewProps) {
  return (
    <PuzzlePacksHomeScreenView
      status={state.status}
      place={state.place}
      gameId={state.gameId}
      onOpen={state.onOpen}
      title={state.title}
      create={state.create}
      createDenial={state.createDenial}
      canCreatePuzzle={state.canCreatePuzzle}
      onCreate={state.onCreate}
      bundledPacks={state.bundledPacks}
      personalDenial={state.personalDenial}
      drafts={state.drafts}
      attempts={state.attempts}
      bookmarks={state.bookmarks}
      playtests={state.playtests}
      published={state.published}
      more={state.more}
      syncing={state.syncing}
      packsStored={state.packsStored}
      renderPreview={state.renderPreview}
      onOpenEdition={state.onOpenEdition}
      onPlay={state.onPlay}
      starting={state.starting}
      playFailure={state.playFailure}
      onRetryPlay={state.onRetryPlay}
      onOpenDraft={state.onOpenDraft}
      onOpenAttempt={state.onOpenAttempt}
      onMoreOwned={state.onMoreOwned}
      onMoreAttempts={state.onMoreAttempts}
      onMorePublished={state.onMorePublished}
    />
  );
}
