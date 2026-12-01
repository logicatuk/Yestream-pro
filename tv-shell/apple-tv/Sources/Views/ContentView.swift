import SwiftUI

public struct ContentView: View {
    @ObservedObject var cloud = CloudSyncService.shared
    @ObservedObject var appState = AppState.shared
    @State private var showingPlaylistsWhileExpired: Bool = false

    public var body: some View {
        Group {
            switch cloud.bootView {
            case .loading:
                DeviceVerifyingView()
            case .recovery:
                DeviceRecoveryView()
            case .retry:
                DeviceRetryView()
            case .conflict:
                DeviceConflictView(isDecommissioned: false)
            case .decommissioned:
                DeviceConflictView(isDecommissioned: true)
            case .expired where !showingPlaylistsWhileExpired || cloud.playlistsLocked:
                DeviceExpiredView(onOpenPlaylists: cloud.playlistsLocked ? nil : {
                    showingPlaylistsWhileExpired = true
                })
            case .expired:
                VStack(spacing: 0) {
                    HStack {
                        Button(action: {
                            showingPlaylistsWhileExpired = false
                        }) {
                            HStack(spacing: 8) {
                                Image(systemName: "chevron.left")
                                Text("Back to Activation")
                            }
                            .font(.system(size: 14, weight: .bold))
                            .frame(height: 38)
                        }
                        .buttonStyle(.bordered)

                        Spacer()

                        Text("DEVICE EXPIRED • MANAGE PLAYLISTS")
                            .font(.system(size: 13, weight: .bold, design: .monospaced))
                            .foregroundColor(Color.orange)
                    }
                    .padding(.horizontal, 48)
                    .padding(.top, 24)
                    .padding(.bottom, 12)
                    .background(Color(red: 0.04, green: 0.06, blue: 0.11))

                    PlaylistsView()
                }
                .background(Color(red: 0.04, green: 0.06, blue: 0.11).ignoresSafeArea())
            case .home:
                ZStack {
                    TabView(selection: $appState.selectedTab) {
                        HomeView()
                            .tabItem {
                                Label("Home", systemImage: "house")
                            }
                            .tag(0)

                        LiveTVView()
                            .tabItem {
                                Label("Live TV", systemImage: "tv")
                            }
                            .tag(1)

                        MoviesView()
                            .tabItem {
                                Label("Movies", systemImage: "film")
                            }
                            .tag(2)

                        SeriesView()
                            .tabItem {
                                Label("Series", systemImage: "play.tv")
                            }
                            .tag(3)

                        EPGGuideView()
                            .tabItem {
                                Label("EPG Guide", systemImage: "calendar.badge.clock")
                            }
                            .tag(4)

                        PlaylistsView()
                            .tabItem {
                                Label("Playlists", systemImage: "list.bullet.rectangle")
                            }
                            .tag(5)

                        FavoritesView()
                            .tabItem {
                                Label("Favorites", systemImage: "heart")
                            }
                            .tag(6)

                        SearchView()
                            .tabItem {
                                Label("Search", systemImage: "magnifyingglass")
                            }
                            .tag(7)

                        SettingsView()
                            .tabItem {
                                Label("Settings", systemImage: "gearshape")
                            }
                            .tag(8)
                    }

                    // Sync / Catalog Loading HUD Overlay
                    if appState.isSyncingCatalog {
                        ZStack {
                            Color.black.opacity(0.65)
                                .ignoresSafeArea()

                            VStack(spacing: 24) {
                                ProgressView()
                                    .progressViewStyle(CircularProgressViewStyle(tint: .white))
                                    .scaleEffect(1.6)

                                VStack(spacing: 10) {
                                    Text(appState.catalogSyncStatus.isEmpty ? "Synchronisation de la liste de lecture" : appState.catalogSyncStatus)
                                        .font(.system(size: 24, weight: .bold))
                                        .foregroundColor(.white)

                                    Text(appState.catalogSyncDetail)
                                        .font(.system(size: 16))
                                        .foregroundColor(.white.opacity(0.85))
                                        .multilineTextAlignment(.center)
                                        .lineSpacing(4)
                                        .padding(.horizontal, 32)
                                }
                            }
                            .padding(40)
                            .frame(minWidth: 540, maxWidth: 680)
                            .background(Color(white: 0.16).opacity(0.95))
                            .cornerRadius(24)
                            .shadow(color: .black.opacity(0.5), radius: 24)
                        }
                        .transition(.opacity.animation(.easeInOut(duration: 0.25)))
                    }

                    if let restoreMsg = cloud.autoRestoreNotice {
                        VStack {
                            Spacer()
                            HStack(spacing: 14) {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundColor(.green)
                                Text(restoreMsg)
                                    .font(.system(size: 16, weight: .semibold))
                                    .foregroundColor(.white)
                                Button("Dismiss") {
                                    cloud.autoRestoreNotice = nil
                                }
                                .buttonStyle(.bordered)
                            }
                            .padding(.horizontal, 24)
                            .padding(.vertical, 12)
                            .background(Color(red: 0.06, green: 0.12, blue: 0.18).opacity(0.96))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12)
                                    .stroke(Color.green.opacity(0.55), lineWidth: 1)
                            )
                            .cornerRadius(12)
                            .padding(.bottom, 28)
                        }
                    }

                    if let banner = cloud.conflictBanner {
                        VStack {
                            HStack(spacing: 16) {
                                Text(banner)
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundColor(.white)
                                Button("Dismiss") {
                                    cloud.conflictBanner = nil
                                }
                                .buttonStyle(.bordered)
                            }
                            .padding(.horizontal, 24)
                            .padding(.vertical, 12)
                            .background(Color.red.opacity(0.92))
                            .cornerRadius(12)
                            .padding(.top, 20)
                            Spacer()
                        }
                    }
                }
            }
        }
        .fullScreenCover(isPresented: $cloud.isTransferModalOpen) {
            DeviceRecoveryView(
                isManualTransfer: true,
                onCancel: {
                    cloud.isTransferModalOpen = false
                }
            )
        }
        .onAppear {
            if appState.playlists.isEmpty {
                appState.selectedTab = 5
            }
        }
        .task {
            // Auto register and sync on launch
            await cloud.registerDevice()
            if appState.activePlaylistId != nil && appState.channels.isEmpty {
                await appState.loadActivePlaylistCatalog(forceRefresh: false)
            }
        }
    }
}
