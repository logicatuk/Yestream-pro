import { tr } from '@iptvnator/tv/ui';
export function HomeSourceStatus({
    actions,
}: {
    actions: { pending: boolean; cancel: () => void; sourceName?: string };
}) {
    return actions.pending ? (
        <div class="home-source-pending" role="status">{tr("Opening the title…")}{actions.sourceName}{' '}
            <button onClick={actions.cancel}>{tr("Cancel opening title")}</button>
        </div>
    ) : null;
}
