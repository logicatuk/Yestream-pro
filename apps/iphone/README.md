# Yestream for iPhone

From the repository root, build the shared player with `pnpm nx build web`.
In this directory run `npm ci --workspaces=false` and `npm run sync`.
Open `ios/App/App.xcodeproj`, select the App scheme and an iPhone simulator,
and run. Repeat the web build and sync after changing the shared interface.
For a physical device, select the appropriate signing team in Xcode.
