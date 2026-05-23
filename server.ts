import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { initializeApp } from "firebase/app";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc } from "firebase/firestore";
import fs from "fs";

// Safe ES Module and CommonJS path resolution fallback
const isESM = typeof import.meta !== "undefined" && !!import.meta.url;
const __filename = isESM ? fileURLToPath(import.meta.url) : ((globalThis as any).__filename || "");
const __dirname = isESM ? path.dirname(__filename) : ((globalThis as any).__dirname || "");

// Initialize Firebase SDK
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "firebase-applet-config.json"), "utf-8")
);
const firebaseApp = initializeApp(firebaseConfig);
const dbId = !firebaseConfig.firestoreDatabaseId || firebaseConfig.firestoreDatabaseId === "default" ? undefined : firebaseConfig.firestoreDatabaseId;
const db = getFirestore(firebaseApp, dbId);


async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = 3000;

  // User Management
  interface UserProfile {
    id: string;
    username: string;
    email: string;
    password?: string;
    photoURL: string;
    tokens: number;
    friends: string[];
    history: { userId: string; timestamp: number }[];
    lastLogin?: number;
    loginStreak?: number;
    interests: string[];
    reports: number;
  }

  const users = new Map<string, UserProfile>();
  const socketToUser = new Map<string, string>();

  // Use Firestore helper to catch operations failing due to missing permissions
  enum OperationType {
    CREATE = 'create',
    UPDATE = 'update',
    DELETE = 'delete',
    LIST = 'list',
    GET = 'get',
    WRITE = 'write',
  }

  interface FirestoreErrorInfo {
    error: string;
    operationType: OperationType;
    path: string | null;
  }

  function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
    const errInfo: FirestoreErrorInfo = {
      error: error instanceof Error ? error.message : String(error),
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  // Pre-load all users from Firestore on start
  const pathForPreload = 'users';
  try {
    const usersCol = collection(db, pathForPreload);
    const usersSnapshot = await getDocs(usersCol);
    usersSnapshot.forEach((doc) => {
      users.set(doc.id, doc.data() as UserProfile);
    });
    console.log(`Preloaded ${users.size} users from Firestore.`);
  } catch (e) {
    console.error("Failed to preload users from Firestore:", e);
  }

  // Helpers to fetch and save user profiles dynamically to Firestore
  const getUserProfile = async (userId: string): Promise<UserProfile | null> => {
    if (users.has(userId)) {
      return users.get(userId)!;
    }
    const pathForGet = `users/${userId}`;
    try {
      const userDocRef = doc(db, "users", userId);
      const userDoc = await getDoc(userDocRef);
      if (userDoc.exists()) {
        const data = userDoc.data() as UserProfile;
        users.set(userId, data);
        return data;
      }
    } catch (error) {
      console.error('Firestore Error doing GET on ' + pathForGet + ':', error);
    }
    return null;
  };

  const saveUserProfile = async (user: UserProfile) => {
    users.set(user.id, user);
    const pathForWrite = `users/${user.id}`;
    try {
      const userDocRef = doc(db, "users", user.id);
      await setDoc(userDocRef, user);
    } catch (error) {
      console.error('Firestore Error doing WRITE on ' + pathForWrite + ':', error);
    }
  };

  const WEEKLY_REWARDS = [
    { day: 1, reward: "1 Token", tokens: 1 },
    { day: 2, reward: "2 Tokens", tokens: 2 },
    { day: 3, reward: "3 Tokens", tokens: 3 },
    { day: 4, reward: "5 Tokens", tokens: 5 },
    { day: 5, reward: "7 Tokens", tokens: 7 },
    { day: 6, reward: "10 Tokens", tokens: 10 },
    { day: 7, reward: "25 Tokens", tokens: 25 },
  ];

  const handleDailyReward = (user: UserProfile) => {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;
    
    let streak = user.loginStreak || 0;
    let claimedToday = false;

    if (!user.lastLogin) {
      streak = 1;
      user.lastLogin = now;
      user.loginStreak = streak;
      const reward = WEEKLY_REWARDS[(streak - 1) % 7];
      user.tokens += reward.tokens;
      claimedToday = true;
    } else {
      const lastLoginDate = new Date(user.lastLogin).setHours(0, 0, 0, 0);
      const todayDate = new Date(now).setHours(0, 0, 0, 0);
      const diffDays = Math.floor((todayDate - lastLoginDate) / oneDay);

      if (diffDays === 1) {
        streak = (streak % 7) + 1;
        user.lastLogin = now;
        user.loginStreak = streak;
        const reward = WEEKLY_REWARDS[(streak - 1) % 7];
        user.tokens += reward.tokens;
        claimedToday = true;
      } else if (diffDays > 1) {
        streak = 1;
        user.lastLogin = now;
        user.loginStreak = streak;
        const reward = WEEKLY_REWARDS[(streak - 1) % 7];
        user.tokens += reward.tokens;
        claimedToday = true;
      } else if (diffDays === 0) {
        claimedToday = false; // Already checked today
      }
    }
    
    return { 
      streak, 
      claimedToday, 
      schedule: WEEKLY_REWARDS,
      currentReward: WEEKLY_REWARDS[(streak - 1) % 7].reward
    };
  };

  // Signaling and Matching Logic
  let waitingUsers: string[] = [];
  const activePairs = new Map<string, string>();
  let totalOnline = 0;

  io.on("connection", (socket) => {
    totalOnline++;
    io.emit("online-count", totalOnline);

    const onAuthSuccess = async (user: UserProfile) => {
      socketToUser.set(socket.id, user.id);
      const reward = handleDailyReward(user);
      await saveUserProfile(user);
      
      socket.emit("auth-success", user);
      if (reward) {
        socket.emit("daily-reward", reward);
      }

      // Send friends list
      const friendsList: UserProfile[] = [];
      for (const fid of user.friends || []) {
        const friendProfile = await getUserProfile(fid);
        if (friendProfile) friendsList.push(friendProfile);
      }
      socket.emit("friends-list", friendsList);
      
      // Send history
      const historyList: any[] = [];
      for (const h of user.history || []) {
        const histProfile = await getUserProfile(h.userId);
        if (histProfile) {
          historyList.push({
            ...histProfile,
            timestamp: h.timestamp
          });
        }
      }
      socket.emit("history-list", historyList);
    };

    socket.on("register", async ({ email, password, username, interests }) => {
      const existingUser = Array.from(users.values()).find(u => u.email === email);
      if (existingUser) {
        socket.emit("error", "User already exists with this email.");
        return;
      }

      const newUser: UserProfile = {
        id: Math.random().toString(36).substr(2, 9),
        username,
        email,
        password, // In a real app, hash this!
        photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
        tokens: 10, // Bonus for registering
        friends: [],
        history: [],
        loginStreak: 0,
        interests: interests || [],
        reports: 0
      };
      await onAuthSuccess(newUser);
    });

    socket.on("login", async ({ email, password }) => {
      const user = Array.from(users.values()).find(u => u.email === email && u.password === password);
      if (!user) {
        socket.emit("error", "Invalid email or password.");
        return;
      }
      await onAuthSuccess(user);
    });

    socket.on("guest-login", async () => {
      const guestId = `guest_${Math.random().toString(36).substr(2, 5)}`;
      const newUser: UserProfile = {
        id: guestId,
        username: `Guest_${guestId.split('_')[1]}`,
        email: `${guestId}@vibeconnect.guest`,
        photoURL: `https://api.dicebear.com/7.x/avataaars/svg?seed=${guestId}`,
        tokens: 5,
        friends: [],
        history: [],
        loginStreak: 0,
        interests: ["Gaming", "Music"],
        reports: 0
      };
      await onAuthSuccess(newUser);
    });

    socket.on("google-login", async ({ email, name, photo }) => {
      let user = Array.from(users.values()).find(u => u.email === email);
      if (!user) {
        user = {
          id: Math.random().toString(36).substr(2, 9),
          username: name,
          email: email,
          photoURL: photo || `https://api.dicebear.com/7.x/avataaars/svg?seed=${name}`,
          tokens: 15, // Bonus for Google signup
          friends: [],
          history: [],
          loginStreak: 0,
          interests: ["Tech", "Travel"],
          reports: 0
        };
      }
      await onAuthSuccess(user);
    });

    socket.on("google-login-firebase", async (userProfile) => {
      await onAuthSuccess(userProfile);
    });

    socket.on("firebase-auto-login", async ({ uid, email, displayName, photoURL }) => {
      try {
        let userProfile = await getUserProfile(uid);
        if (!userProfile) {
          userProfile = {
            id: uid,
            username: displayName || `User_${uid.substring(0, 5)}`,
            email: email || "",
            photoURL: photoURL || `https://api.dicebear.com/7.x/avataaars/svg?seed=${uid}`,
            tokens: 15,
            friends: [],
            history: [],
            interests: ["Tech", "Travel"],
            reports: 0
          };
          await saveUserProfile(userProfile);
        }
        await onAuthSuccess(userProfile);
      } catch (err) {
        console.error("Firebase auto login handler failure:", err);
      }
    });

    socket.on("report-user", async () => {
      const partnerSocketId = activePairs.get(socket.id);
      if (partnerSocketId) {
        const partnerUserId = socketToUser.get(partnerSocketId);
        if (partnerUserId) {
          const partner = users.get(partnerUserId);
          if (partner) {
            partner.reports += 1;
            await saveUserProfile(partner);
            console.log(`User ${partnerUserId} reported. Total reports: ${partner.reports}`);
          }
        }
        // Auto-disconnect after report
        io.to(socket.id).emit("partner-disconnected");
        io.to(partnerSocketId).emit("partner-disconnected");
        activePairs.delete(socket.id);
        activePairs.delete(partnerSocketId);
      }
    });

    socket.on("typing", (isTyping) => {
      const partnerId = activePairs.get(socket.id);
      if (partnerId) {
        io.to(partnerId).emit("typing", isTyping);
      }
    });

    socket.on("find-partner", async () => {
      const userId = socketToUser.get(socket.id);
      if (!userId) return;

      const user = users.get(userId);
      if (!user || user.tokens <= 0) {
        socket.emit("error", "Insufficient tokens. Please buy more.");
        return;
      }

      // Deduct 1 token for finding a partner (as requested: text/vc both use tokens)
      user.tokens -= 1;
      await saveUserProfile(user);
      socket.emit("user-data", user);

      // Remove from waiting if already there
      waitingUsers = waitingUsers.filter(id => id !== socket.id);
      
      // If already in a pair, notify the other person and unpair
      const currentPartnerSocketId = activePairs.get(socket.id);
      if (currentPartnerSocketId) {
        io.to(currentPartnerSocketId).emit("partner-disconnected");
        activePairs.delete(currentPartnerSocketId);
        activePairs.delete(socket.id);
      }

      if (waitingUsers.length > 0) {
        const partnerSocketId = waitingUsers.shift()!;
        activePairs.set(socket.id, partnerSocketId);
        activePairs.set(partnerSocketId, socket.id);

        const partnerUserId = socketToUser.get(partnerSocketId);
        const partnerProfile = partnerUserId ? users.get(partnerUserId) : null;

        if (partnerProfile) {
          // Update history for both
          const now = Date.now();
          if (!user.history.find(h => h.userId === partnerUserId)) {
            user.history.unshift({ userId: partnerUserId, timestamp: now });
          }
          if (!partnerProfile.history.find(h => h.userId === userId)) {
            partnerProfile.history.unshift({ userId: userId, timestamp: now });
          }
          await saveUserProfile(user);
          await saveUserProfile(partnerProfile);
          
          // Emit updated history
          const userHistory = [];
          for (const h of user.history) {
            const hp = await getUserProfile(h.userId);
            if (hp) userHistory.push({ ...hp, timestamp: h.timestamp });
          }
          const partnerHistory = [];
          for (const h of partnerProfile.history) {
            const hp = await getUserProfile(h.userId);
            if (hp) partnerHistory.push({ ...hp, timestamp: h.timestamp });
          }
          socket.emit("history-list", userHistory);
          io.to(partnerSocketId).emit("history-list", partnerHistory);
        }

        // Notify both users they are paired
        io.to(socket.id).emit("paired", { 
          partnerId: partnerSocketId, 
          partnerProfile,
          initiate: true 
        });
        io.to(partnerSocketId).emit("paired", { 
          partnerId: socket.id, 
          partnerProfile: user,
          initiate: false 
        });
        
        console.log(`Paired ${socket.id} with ${partnerSocketId}`);
      } else {
        waitingUsers.push(socket.id);
        socket.emit("waiting");
      }
    });

    socket.on("send-friend-request", () => {
      const partnerSocketId = activePairs.get(socket.id);
      if (partnerSocketId) {
        io.to(partnerSocketId).emit("friend-request-received", { from: socket.id });
      }
    });

    socket.on("accept-friend-request", async () => {
      const partnerSocketId = activePairs.get(socket.id);
      if (!partnerSocketId) return;

      const userId = socketToUser.get(socket.id);
      const partnerUserId = socketToUser.get(partnerSocketId);

      if (userId && partnerUserId) {
        const user = users.get(userId);
        const partner = users.get(partnerUserId);

        if (user && partner && !user.friends.includes(partnerUserId)) {
          user.friends.push(partnerUserId);
          partner.friends.push(userId);
          
          // Bonus tokens for becoming friends
          user.tokens += 2;
          partner.tokens += 2;

          await saveUserProfile(user);
          await saveUserProfile(partner);

          socket.emit("user-data", user);
          io.to(partnerSocketId).emit("user-data", partner);
          
          socket.emit("friend-added", { partnerUserId: partnerUserId, partnerProfile: partner });
          io.to(partnerSocketId).emit("friend-added", { partnerUserId: userId, partnerProfile: user });
        }
      }
    });

    socket.on("signal", ({ to, signal }) => {
      io.to(to).emit("signal", { from: socket.id, signal });
    });

    socket.on("chat-message", (message) => {
      const partnerId = activePairs.get(socket.id);
      if (partnerId) {
        io.to(partnerId).emit("chat-message", message);
      }
    });

    socket.on("update-profile", async ({ username, interests }) => {
      const userId = socketToUser.get(socket.id);
      if (!userId) return;
      const user = users.get(userId);
      if (user) {
        user.username = username || user.username;
        user.interests = interests || user.interests;
        await saveUserProfile(user);
        socket.emit("user-data", user);
        socket.emit("success", "Profile updated successfully!");
      }
    });

    socket.on("change-password", async ({ oldPassword, newPassword }) => {
      const userId = socketToUser.get(socket.id);
      if (!userId) return;
      const user = users.get(userId);
      if (user && user.password === oldPassword) {
        user.password = newPassword;
        await saveUserProfile(user);
        socket.emit("success", "Password changed successfully!");
      } else {
        socket.emit("error", "Incorrect old password.");
      }
    });

    socket.on("remove-friend", async (friendId) => {
      const userId = socketToUser.get(socket.id);
      if (!userId) return;
      const user = users.get(userId);
      const friend = users.get(friendId);
      if (user && friend) {
        user.friends = user.friends.filter(id => id !== friendId);
        friend.friends = friend.friends.filter(id => id !== userId);
        await saveUserProfile(user);
        await saveUserProfile(friend);
        
        socket.emit("user-data", user);
        
        const flist = [];
        for (const fid of user.friends) {
          const fp = await getUserProfile(fid);
          if (fp) flist.push(fp);
        }
        socket.emit("friends-list", flist);
        socket.emit("success", "Friend removed.");
      }
    });

    socket.on("delete-account", async () => {
      const userId = socketToUser.get(socket.id);
      if (!userId) return;
      users.delete(userId);
      socketToUser.delete(socket.id);
      try {
        await deleteDoc(doc(db, "users", userId));
      } catch (error) {
        console.error('Firestore Error doing DELETE on users/' + userId + ':', error);
      }
      socket.emit("account-deleted");
    });

    socket.on("disconnect", () => {
      totalOnline--;
      io.emit("online-count", totalOnline);
      console.log("User disconnected:", socket.id, "Total online:", totalOnline);
      waitingUsers = waitingUsers.filter(id => id !== socket.id);
      
      const partnerId = activePairs.get(socket.id);
      if (partnerId) {
        io.to(partnerId).emit("partner-disconnected");
        activePairs.delete(partnerId);
        activePairs.delete(socket.id);
      }
    });
  });

  // Google OAuth EndPoints
  app.get('/api/auth/google/url', (req, res) => {
    const origin = (req.query.origin as string) || process.env.APP_URL || 'https://ais-dev-yy6go6k5kaxsb3chn6tbps-522044540184.asia-southeast1.run.app';
    const redirectUri = `${origin.replace(/\/$/, '')}/auth/google/callback`;

    const scopes = [
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
    ];

    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      access_type: 'offline',
      prompt: 'consent'
    });

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    res.json({ url: authUrl });
  });

  app.get(['/auth/google/callback', '/auth/google/callback/'], async (req, res) => {
    const { code } = req.query;
    if (!code) {
      return res.status(400).send("Authorization code missing.");
    }

    try {
      // Reconstitute exact redirectUri based on current host/protocol of request
      const proto = req.headers['x-forwarded-proto'] || req.protocol;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const redirectUri = `${proto}://${host}/auth/google/callback`;

      // 1. Exchange authorization code for tokens
      const tokenUrl = 'https://oauth2.googleapis.com/token';
      const tokenResponse = await fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          code: code as string,
          client_id: process.env.GOOGLE_CLIENT_ID || '',
          client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        }).toString()
      });

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        console.error("Token exchange failed:", errorText);
        return res.status(500).send(`Failed to exchange authorization code. Error: ${errorText}`);
      }

      const tokenData = (await tokenResponse.json()) as { access_token: string; id_token?: string };

      // 2. Fetch user information
      const userInfoUrl = 'https://www.googleapis.com/oauth2/v3/userinfo';
      const userInfoResponse = await fetch(userInfoUrl, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`
        }
      });

      if (!userInfoResponse.ok) {
        throw new Error("Failed to fetch user info from Google");
      }

      const userData = (await userInfoResponse.json()) as { email: string; name: string; picture?: string };

      res.send(`
        <html>
          <body style="background: #050505; color: #f4f4f5; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;">
            <div style="text-align: center; border: 1px solid rgba(255,255,255,0.1); padding: 3rem; border-radius: 20px; background: rgba(255,255,255,0.02); backdrop-filter: blur(10px); max-width: 400px; box-shadow: 0 4px 30px rgba(0, 0, 0, 0.5);">
              <h2 style="color: #22d3ee; margin-top: 0; font-weight: 900; letter-spacing: -0.05em; font-size: 24px;">Vibe<span style="color: #a855f7;">Connect</span></h2>
              <h3 style="color: #a855f7; margin-bottom: 0.5rem; font-size: 18px; font-weight: 700;">Syncing Social Login...</h3>
              <p style="color: #71717a; font-size: 13px; margin-bottom: 2rem;">Connecting your secure Google Auth profile.</p>
              <div style="border: 4px solid rgba(255,255,255,0.1); border-top: 4px solid #a855f7; border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin: 0 auto 2rem;"></div>
              <p style="color: #a1a1aa; font-size: 11px; margin-top: 2rem; text-transform: uppercase; tracking-wider: 0.1em; font-weight: 800;">Securing credentials</p>
            </div>
            <style>
              @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
              }
            </style>
            <script>
              if (window.opener) {
                window.opener.postMessage({ 
                  type: 'GOOGLE_AUTH_SUCCESS', 
                  user: { 
                    email: ${JSON.stringify(userData.email)}, 
                    name: ${JSON.stringify(userData.name)}, 
                    photo: ${JSON.stringify(userData.picture || '')} 
                  } 
                }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
          </body>
        </html>
      `);
    } catch (err: any) {
      console.error("OAuth error:", err);
      res.status(500).send(`Authentication error: ${err.message}`);
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
