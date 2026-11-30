export const settings = {
  appHealth: {
    title: 'App & permissions',
    loading: 'Checking this installation…',
    failed: 'Could not read this installation.',
    retry: 'Check again',
    signatures: {
      'developer-id': 'Developer ID signature verified',
      'ad-hoc': 'Temporary preview build',
      unverified: 'Signature could not be verified',
      development: 'Development app',
      unavailable: 'Signature check unavailable',
    },
    signedHint:
      'Updates must keep the same developer identity. A new computer still needs its own permission approvals.',
    previewHint:
      'For everyday use, install a verified release. Replacing it with a temporary build can ask for permissions again.',
    build: 'Build',
    platform: 'System',
    team: 'Developer team',
    unknown: 'Not recorded',
    copy: 'Copy app information',
    copied: 'Copied',
    copyFailed: 'Could not copy app information.',
    safeCopy:
      'Includes only version, build and signature information. No conversations, file paths or credentials.',
    permissions: 'Access only what you use',
    permissionHint:
      'macOS grants each permission separately. Signing does not enable permissions for you.',
    open: 'Open settings',
    openFailed: 'Open System Settings → Privacy & Security to review permissions.',
    panes: {
      files: {
        title: 'Files and folders',
        hint: 'Read session records in protected folders or on external drives.',
      },
      network: { title: 'Local network', hint: 'Connect to an Office on another computer.' },
      accessibility: {
        title: 'Accessibility',
        hint: 'Control a supported terminal when sending or switching to it. Not needed just to read sessions.',
      },
    },
    restartHint:
      'If macOS asks you to restart after a change, quit and reopen Agent Office. For repeated prompts, compare the build and developer identity before resetting permissions.',
  },
  windowsSupport:
    'Windows preview: session browsing, search, notes and desk pets are available. Local terminal focus, sending and prompt answers are not supported yet. A remote office has its own host capabilities and permissions.',
  title: 'Connections & Settings',
  subtitle: 'Choose which teammates you meet and which records you keep.',
  projectHidden: 'Project',
  categoriesAria: 'Settings categories',
  categories: {
    general: { label: 'General', hint: 'Language, privacy and what the app may do for you.' },
    appearance: {
      label: 'Appearance',
      hint: 'How your teammates look and move, and how text reads.',
    },
    office: { label: 'Office', hint: 'When teammates stand by, go off duty and get archived.' },
    spaces: { label: 'Spaces', hint: 'Zones you split the office into.' },
    connections: { label: 'Connections', hint: 'Tools, other offices and your phone.' },
    records: { label: 'Records', hint: 'Which records come in, which stay out, and MCP.' },
    terminal: {
      label: 'Terminal',
      hint: "The app's own terminal: how sessions open, and sleeping idle ones to free memory.",
    },
  },
  window: { title: 'Settings', opening: 'Opening settings…' },
  language: {
    title: 'Language',
    hint: "System language falls back to English when it isn't supported.",
  },
  connectors: {
    title: 'Tools connected to the Office',
    refresh: 'Refresh connections',
    count: (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`,
    connected: 'Records connected',
    paused: 'Connection paused',
    missing: 'No records found',
    error: 'Check the connection',
    collect: (provider: string) => `Collect from ${provider}`,
    pathHidden: 'Local record path hidden',
    checkedAgo: (ago: string) => `Checked ${ago}`,
    notChecked: 'Not checked yet',
    readOnly: 'Source never modified',
  },
  office: {
    title: 'Office settings',
    body: 'Every timer counts from the last activity. Once work wraps up, teammates go from Standing by → Resting → Off duty. Pinned teammates keep their desks.',
    autoArchive: 'Move to Archive automatically',
    autoArchiveHint: 'When off, teammates stay in the Lounge. You can still archive them yourself.',
    bubble: 'Keep speech bubbles',
    bubbleAria: 'How long speech bubbles stay',
    hours: (h: number) => `${h} ${h === 1 ? 'hour' : 'hours'}`,
    ready: 'Standing by after finishing',
    readyAria: 'How long to show Standing by',
    forMinutes: (min: number) => `For ${min} min`,
    standby: 'Off duty · to the Lounge',
    standbyAria: 'Time until off duty',
    after: (duration: string) => `After ${duration}`,
    archive: 'To the Archive',
    archiveAria: 'Time until archive',
    afterDays: (d: number) => `After ${d} ${d === 1 ? 'day' : 'days'}`,
    schedule: (schedule: string) => `Last activity → ${schedule}`,
    helperNote:
      "Helpers leave their results and step away when the main teammate starts its next request. They stay if they're still working or waiting on you. When the main teammate goes off duty, they're folded into its earlier work.",
  },
  /** The desk dock (#228): tiny names and dots, the pill. Desktop only. */
  dock: {
    title: 'Dock',
    tinyNames: 'Names on tiny desks',
    tinyNamesHint: 'Show a small name over each tiny desk. Off, the name shows on hover.',
    tinyFinalDot: 'Final replies on tiny dots',
    tinyFinalDotHint: 'Off, tiny desks only get a dot for calls and errors.',
    pill: 'Dock controls',
    pillHint: 'How the floating pill with the dock buttons shows at rest.',
    pillChoices: {
      always: 'Always clear',
      subdued: 'Faint until hovered',
      hover: 'Only when the mouse is near',
    },
    pillReset: 'Reset pill position',
    pillResetHint: 'Puts the pill back at the right end of the dock.',
    pillResetDone: 'The dock pill went back to the right end.',
    resetButton: 'Reset',
  },
  /** What each screen shows (#324): one card per mode, the rest under 'More'. */
  views: {
    title: 'What each screen shows',
    hint: 'Pick what each look draws. Left alone it stays as it is; open More for the finer details.',
    more: 'More',
    preview: (mode: string) => `${mode} preview`,
    demo: 'Shown with sample teammates until yours arrive.',
    modes: {
      pet: { title: 'Desk pet', hint: 'The small pet of the folded dock.' },
      dock: { title: 'Office row & floor', hint: 'The desks along the bottom of the screen.' },
      tiny: { title: 'Tiny', hint: 'The row and floor at helper-desk size.' },
      office: { title: 'Big office', hint: 'The office map of the main window.' },
    },
    pet: {
      tally: 'Numbers pill',
      tallyHint: 'Counts who waits, has results, works or stands by. Off, one short summary.',
      groups: 'What it counts (every pill)',
      groupsHint:
        'The groups the numbers pills count, shared by the pet, row, floor and tiny pills. The pet arrows step through these teammates only.',
      name: 'Name tag',
      nameHint: 'When the name shows under the pet.',
      names: { speaking: 'When speaking', always: 'Always', never: 'Never' },
      turnEffect: 'Turn effect',
      turnEffectHint: 'A slide and a puff when the pet turns to someone else.',
      petting: 'Petting',
      pettingHint: 'Rub the pet to make it happy. Off, the hand cursor goes too.',
    },
    desk: {
      branch: 'Branch tags',
      branchHint: 'The git branch under each desk.',
      tally: 'Numbers pill',
      tallyHint:
        'A coloured dot and a number per group, like the pet; hover a number to see who. Off, the "N teammates · N waiting" summary. Pick the groups under the desk pet\'s More.',
      tinyTallyHint:
        "The pet's coloured numbers, small; hover a number to see who. Off, just the headcount.",
      hideRead: 'Fold read replies',
      hideReadHint: 'A final reply you read leaves its bubble; hovering brings it back.',
      papers: 'Paper piles',
      papersHint: 'Papers stack up on a busy desk.',
      beacon: 'Working light',
      beaconHint: 'A light over each desk at work.',
      focus: 'Focus effects',
      focusHint: 'Sparks and heat around a teammate deep in work.',
      effects: 'Desk effects',
      effectsHint: 'Focus effects and paper piles on tiny desks too.',
      cardOutputs: 'Outputs on the work card',
      cardOutputsHint:
        'The work card gets an Outputs tab listing the documents and pages this teammate created.',
      chatOutputs: 'Outputs in the chat',
      chatOutputsHint:
        'A small chip under the message that made a file. Click to preview it or open it in its app.',
      terminalButton: 'Terminal manager button',
      terminalButtonHint:
        'Puts a terminal icon on the pill of the tiny dock and desk rows. It opens the terminal manager window.',
      returnButton: 'Back-to-dock button',
      returnButtonHint:
        'A large button floats at the bottom of the office to go back to the dock as you left it.',
    },
  },
  /** Reading final replies by opening a card (#228). */
  reading: {
    title: 'Read on open',
    restorePinned: 'Reopen pinned cards',
    restorePinnedHint:
      'When the app starts again, the work cards you pinned open where they were. Colleagues moved to the lounge or the archive open too; ones whose records are gone are skipped.',
    readOnOpen: 'Opening a card marks replies read',
    readOnOpenHint:
      "A teammate's work card you keep open marks its final replies read. Off, they stay unread until you mark them, message the teammate or jump to its terminal.",
    dwell: 'Wait before marking read',
    dwellAria: 'Time a card stays open before marking read',
    now: 'Right away',
    nowHint: 'Browsing teammates with J/K marks each one read as soon as its card opens.',
    seconds: (n: number) => `${n} ${n === 1 ? 'second' : 'seconds'}`,
  },
  /** Helper desks (#228). */
  helpers: {
    title: 'Helper desks',
    show: 'Show helper desks',
    showHint:
      "Helpers sit at small desks beside their teammate. Off, they're still in the teammate's card under Work details › Linked helpers and forks.",
    stackAt: 'Stack helpers at',
    stackAtAria: 'Number of helpers that share one stacked desk',
    people: (n: number) => `${n} or more`,
    retain: 'Keep an unfinished helper',
    retainAria: 'How long a quiet, unfinished helper keeps its desk',
    minutes: (min: number) => `${min} minutes`,
  },
  /** The big office's dragged column widths (#228). */
  text: {
    title: 'Text',
    size: 'Text size',
    sizeHint:
      'Work cards (conversation, info, notes), speech bubbles, the roster, the memory drawer and bookmarks, the command palette and settings. Tab names, desks, tiny desks, name plates and the dock window keep their size; dock bubbles grow up to Large to fit the window.',
    sizes: { small: 'Small', normal: 'Normal', large: 'Large', larger: 'Larger' },
    font: 'Font',
    fontHint:
      'The font of the same reading text. Name plates and badges keep their pixel lettering; code stays monospaced.',
    fonts: { system: 'System default', pretendard: 'Pretendard', mono: 'Monospace' },
    preview: 'Preview',
    previewText: 'Done. I fixed 3 tests in the login flow — npm test passes.',
  },
  glass: {
    title: 'Window glass',
    level: 'See-through',
    hint: "Turns the work card popup and the big office's left menu and right column into frosted glass. Higher lets more of the blurred background through.",
    platformHint:
      "Lays less colour over the Mac's blurring glass material and adds a light rim. Windows has no blurring material, so it keeps its look.",
    value: (n: number) => `${n}%`,
    off: 'Default',
    reset: 'Back to default',
    resetHint: 'Returns to the look from before.',
  },
  panels: {
    title: 'Panel widths',
    reset: 'Reset panel widths',
    resetHint: "Puts the big office's left menu and right column back to their default widths.",
    resetDone: 'Panel widths are back to their defaults.',
  },
  terminalTitle: 'Terminal and answers',
  builtinTitle: 'Built-in terminal',
  builtinUnsupported: 'The built-in terminal works on macOS and Linux for now.',
  terminalDesktopOnly: 'The built-in terminal is in the desktop app.',
  builtinSleep: 'Put idle sessions to sleep',
  builtinSleepHint:
    "A built-in session left quiet (no output, no typing, no window on it, its conversation neither working nor waiting for you) has its agent ended to free memory, and stays listed as asleep. Opening it continues the same conversation in the same folder. Shells and sessions the office can't continue never sleep.",
  builtinSleepMinutes: 'Sleep after',
  builtinSleepMinutesHint: 'How long a session stays quiet before it sleeps.',
  builtinSleepAfter: (minutes: number) =>
    minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`,
  builtinTerminal: 'Built-in terminal (experimental)',
  builtinTerminalHint:
    "Offers the app's own terminal when starting a session, without tmux or Orca. Conversations started there keep running when windows close, and replies from a card reach them like tmux. macOS and Linux.",
  builtinTerminalWindow: 'Open the terminal window on start',
  builtinTerminalWindowHint:
    'A session started in the built-in terminal shows its window right away. Off, it starts hidden and runs in the background: open it from the list below or with Go to terminal.',
  builtinList: {
    title: 'Built-in terminals running',
    hint: 'Sessions the app keeps running in the background. Hiding a window keeps its session; ending stops the agent.',
    daemonOff: 'The built-in terminal is not running. It starts with the first session.',
    daemonError: (reason: string) => `Couldn't read the built-in terminal: ${reason}`,
    summary: (live: number, memory: string) =>
      `${live} running${memory ? ` · terminal host ${memory}` : ''}`,
    empty: 'Nothing is running in the built-in terminal.',
    hidden: 'Folders and names are hidden while screen content is hidden.',
    unknown: 'No conversation found',
    started: (when: string) => `Started ${when}`,
    memory: (size: string) => `Memory ${size}`,
    pid: (pid: number) => `PID ${pid}`,
    windowOpen: 'Window open',
    background: 'In the background',
    ended: (code: number | null) => (code === null ? 'Ended' : `Ended (code ${code})`),
    open: 'Open',
    hide: 'Hide',
    kill: 'End',
    refresh: 'Refresh',
    manager: 'Terminal manager',
    group: (name: string, count: number) => `${name}: ${count} session${count === 1 ? '' : 's'}`,
    managerTitle: 'See every session in one window, one at a time',
    asleep: 'Asleep',
    asleepAt: (when: string) => `Asleep since ${when}`,
  },
  builtinOpenIn: 'Go to terminal opens',
  builtinOpenInHint:
    'The terminal manager keeps one window and draws only the session you look at; its own window opens a window per session.',
  builtinOpenInManager: 'In the terminal manager',
  builtinOpenInWindow: 'In its own window',
  builtinPreview: 'Terminal manager preview',
  builtinPreviewHint:
    'What shows under the sessions you are not looking at. The latest message shows the latest reply of the conversation there, or a few rows of its screen when none is linked.',
  builtinPreviewMessage: 'Latest message',
  builtinPreviewScreen: 'Terminal screen',
  builtinPreviewOff: 'Off',
  termFontSize: 'Terminal text size',
  termFontSizeHint:
    'Text size of the mini and built-in terminal windows. ⌘= / ⌘- in a terminal change it too, and ⌘0 brings back the default (12px). Kept on this computer.',
  tmuxSkip: 'Start terminals without permission prompts',
  tmuxSkipHint:
    'Starting a new session, continuing or forking one from the Start a session sheet (Orca, tmux, Terminal or a copied command) runs Claude Code with --dangerously-skip-permissions and Codex with --dangerously-bypass-approvals-and-sandbox (--yolo). Commands and file edits run without asking, so turn this on only for projects you trust. A terminal already running picks it up on its next start.',
  /** Desktop only (#369): the installed app's one launch-time look at GitHub releases. */
  updates: {
    title: 'Updates',
    startupCheck: 'Check for a new version on launch',
    startupCheckHint:
      'When the installed app opens, it asks GitHub once whether a newer stable release is out, without sending any office data. Turn this off and no request is made.',
  },
  /** Desktop only (#229). */
  notifications: {
    title: 'Notifications',
    finals: 'Final replies',
    finalsHint: 'Notify when a teammate finishes and sends its final reply.',
    calls: 'Calls and errors',
    callsHint: 'Notify when a teammate waits on a question or permission, or runs into an error.',
    sound: 'Play a sound',
    soundHint:
      "Uses the system notification sound. Nothing shows for a teammate whose card you're looking at, and hidden screen content keeps notifications free of names and messages.",
    historyNote:
      'Excerpts from notifications shown before you turned on hidden screen content may remain in the system notification history.',
  },
  rhythm: {
    title: 'Fit your work rhythm',
    pause: 'Pause collecting',
    pauseAria: 'Pause collecting',
    pauseHint: 'Existing records stay viewable.',
    motion: 'Reduce motion',
    motionHint: 'Teammates keep you company quietly at their desks.',
    privacy: 'Hide screen content',
    privacyAria: 'Hide screen content',
    privacyHint: 'Masks titles, projects and conversations.',
    terminal: 'Send to terminal',
    terminalHint:
      "Keep talking to a resting Claude Code session in Orca or tmux, right from its work card. It's just like typing into that terminal yourself, so a session started without permission prompts runs it as-is. If its input box already has text, you'll see it first and can clear it (it goes to your clipboard) before sending. Only available in this desktop app. On by default — turn it off here; turning it back on asks you to confirm.",
  },
  records: {
    title: 'Recent records per tool',
    body: 'Sessions in this range go into the Office and Memory. Large files are read from the start and the most recent part.',
    aria: 'Sessions to collect per tool',
    recent: (n: number) => `Latest ${n}`,
  },
  zones: {
    title: 'Custom office zones',
    body: "When teammates crowd into one project, like a monorepo, split them into zones by worktree, folder or branch. Create one from “Zone” next to the project on a teammate's work card.",
    empty: 'No zones yet. Everyone is grouped by project.',
    nameAria: (name: string) => `${name} zone name`,
    projectRuleTitle: 'A rule that joins an automatic project zone',
    projectZone: 'Project zone',
    sent: (n: number) => `${n} ${n === 1 ? 'teammate' : 'teammates'} sent`,
    removeRule: (value: string) => `${value} · Click to remove this rule`,
    hidden: 'Hidden',
    oneSession: '1 session',
  },
  exclude: {
    title: 'Projects excluded from records',
    body: 'Also hidden from the Office, search, handoffs and MCP.',
  },
  local: {
    title: 'Only on this computer.',
    body: "No auth files are imported and no models are called. Common token patterns in logs are masked, and sources are only ever read. What you write is typed into a terminal only when you send it with ‘Send to terminal’ (on by default, and you can turn it off), and a prompt is answered only when you press its button after turning answering on (off by default). Hide screen content only changes the display; it doesn't block OS screen capture.",
  },
  mcp: {
    title: 'Bring back memories with MCP',
    bodyBefore:
      "Reads lists, search, evidence and handoffs from the app's local store. Connect it with ",
    bodyAfter: ' in the dev repository.',
    footnote: 'Read-only · No auto-install · Start the app first',
  },
};
