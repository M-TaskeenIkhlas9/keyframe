// Message types exchanged between content script, panel and service worker.
//
// NOTE: chrome.runtime messaging serializes with a JSON-like structured clone
// that does NOT preserve Blob or ArrayBuffer. Frames therefore cross the
// boundary as base64 data URLs and are re-inflated to Blobs in the worker.
export const MSG = {
  CAPTURE_TAB: 'capture-tab',        // content -> sw: composited-tab fallback
  SAVE_NOTE: 'save-note',            // content -> sw
  LIST_NOTES: 'list-notes',          // content -> sw
  DELETE_NOTE: 'delete-note',        // content -> sw
  UPDATE_NOTE: 'update-note',        // content -> sw
  GET_IMAGE: 'get-image',            // content -> sw: returns data URL
  DESCRIBE_FRAME: 'describe-frame',  // content -> sw: Claude caption
  SUMMARIZE: 'summarize',            // content -> sw: Claude lecture synthesis
  EXPORT_MD: 'export-md',            // content -> sw
  NOTE_ADDED: 'note-added',          // sw -> content: refresh panel
  COMMAND: 'command',
  LIST_VIDEOS: 'list-videos',        // notebook -> sw
  SEARCH: 'search',                  // notebook -> sw
  OPEN_NOTEBOOK: 'open-notebook',    // content -> sw
  SET_NOTEBOOK: 'set-notebook',      // notebook -> sw: file a video under a name
  LIST_NOTEBOOKS: 'list-notebooks',  // notebook -> sw
  CHAT: 'chat',                      // panel -> sw: ask about this video
  PRINT_DATA: 'print-data',          // print page -> sw: everything it renders
  EXPORT_ALL: 'export-all',          // notebook -> sw: full backup archive
  IMPORT_ALL: 'import-all',          // notebook -> sw: restore a backup
  SHARE_HTML: 'share-html',          // notebook -> sw: one self-contained file                // sw -> content: keyboard command fired
};
