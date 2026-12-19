// Content of the XDG autostart entry the app writes on Linux.
// app.setLoginItemSettings() is a no-op there.

const MARKER = 'X-Simplexity-Managed=true';

// Desktop-entry Exec quoting: escape for the quoted argument first, then apply
// the string-level backslash escape on top, and double any % so it is not read
// as a field code.
function quoteExecArgument(value) {
  const quoted = String(value)
    .replace(/(["`$\\])/g, '\\$1')
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '%%');
  return `"${quoted}"`;
}

// Inside an AppImage execPath points into a temporary mount that changes on
// every launch; APPIMAGE is the stable path of the file itself.
function launchCommand(env, execPath) {
  return `${quoteExecArgument(env.APPIMAGE || execPath)} --hidden`;
}

function desktopEntry(env, execPath) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Simplexity AI',
    'Comment=Start Simplexity AI in the system tray',
    `Exec=${launchCommand(env, execPath)}`,
    'Icon=simplexity-ai-app',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    'X-KDE-autostart-after=panel',
    MARKER,
    '',
  ].join('\n');
}

module.exports = { MARKER, quoteExecArgument, launchCommand, desktopEntry };
