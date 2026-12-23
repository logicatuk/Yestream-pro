import { TvDialog, tr } from '@iptvnator/tv/ui';

export function ExitDialog({
    onCancel,
    onExit,
}: {
    onCancel: () => void;
    onExit: () => void;
}) {
    return (
        <TvDialog
            title={tr('Exit Yestream?')}
            close={onCancel}
            className="tv-exit-dialog"
        >
            <div class="tv-exit-actions">
                <button
                    type="button"
                    data-dialog-initial
                    onClick={onCancel}
                >
                    {tr('Cancel')}
                </button>
                <button
                    type="button"
                    class="tv-exit-confirm"
                    onClick={onExit}
                >
                    {tr('Exit')}
                </button>
            </div>
        </TvDialog>
    );
}
