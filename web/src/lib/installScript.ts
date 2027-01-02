// Apart from install.ts because the root layout runs on the server, which can't read a value from a client file.

/** Runs in <head>: the browser may offer to install before React has loaded. install.ts picks the offer up. */
export const INSTALL_SCRIPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.chInstall=e})`;
