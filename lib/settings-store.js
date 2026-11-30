// Settings file (config.json in the app's userData folder), replacing
// electron-store (T-06).
//
// - Same file and format as electron-store wrote (tab-indented JSON), so
//   existing settings are read as they are.
// - Kept in memory: electron-store re-read and re-parsed the whole file on
//   every get(), and the file also holds the cached announcement texts.
// - One instance per file for the whole process (main.js and
//   notification-manager.js share it), so cached values cannot go stale
//   against each other.
// - Writes go to a temporary file that is then renamed over config.json, so
//   a crash mid-write cannot leave half a file.
// - A file that is not valid JSON is moved aside (config.json.corrupt-<time>)
//   and the app starts with defaults instead of failing to start.

const fs = require('fs');
const path = require('path');

const instances = new Map();

class SettingsStore {
  constructor(file) {
    this.file = file;
    this.data = this.read();
  }

  read() {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
    }
    try {
      const data = JSON.parse(text);
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      const aside = `${this.file}.corrupt-${Date.now()}`;
      try { fs.renameSync(this.file, aside); } catch {}
      console.error(`Settings file was not valid JSON; moved to ${aside} and starting with defaults.`);
      return {};
    }
  }

  get(key, defaultValue) {
    return Object.prototype.hasOwnProperty.call(this.data, key) ? this.data[key] : defaultValue;
  }

  set(key, value) {
    if (key && typeof key === 'object') {
      Object.assign(this.data, key);
    } else if (value === undefined) {
      delete this.data[key];
    } else {
      this.data[key] = value;
    }
    this.write();
  }

  write() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, '\t'));
    fs.renameSync(tmp, this.file);
  }
}

function openSettingsStore(file) {
  const key = path.resolve(file);
  if (!instances.has(key)) instances.set(key, new SettingsStore(key));
  return instances.get(key);
}

module.exports = { openSettingsStore, SettingsStore };
