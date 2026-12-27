const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");

function createWindow() {
  const win = new BrowserWindow({
    width: 400,
    height: 700,
    frame: false,
    transparent: true,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      backgroundThrottling: false, // keep countdown running when it's minimized
    },
  });
  win.loadFile("index.html");
}

ipcMain.on("minimize", (e) => BrowserWindow.fromWebContents(e.sender).minimize());
ipcMain.on("close", (e) => BrowserWindow.fromWebContents(e.sender).close());

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());