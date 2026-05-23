import React, { useEffect, useRef, useState, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import { 
  Video, VideoOff, Mic, MicOff, Send, SkipForward, Users, 
  MessageSquare, Shield, Coins, UserPlus, UserCheck, 
  LogOut, Sparkles, Crown, CreditCard, X, Mail, Lock, User as UserIcon,
  CircleStop, CheckCircle2, AlertCircle, Search, UserPlus2, Check, XCircle,
  Clock, Gift, Calendar, Phone, Flag, Smile, Zap, Heart, Music, Gamepad2, Plane, Laptop, Palette, Film, Trophy, Book, Utensils, Shirt,
  Settings, Trash2, Key, UserCircle, ChevronRight, LogOut as LogOutIcon, Trash
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db } from "./firebase";


function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

interface UserProfile {
  id: string;
  username: string;
  email: string;
  photoURL: string;
  tokens: number;
  friends: string[];
  interests: string[];
}

const AVAILABLE_INTERESTS = [
  { name: "Music", icon: Music },
  { name: "Gaming", icon: Gamepad2 },
  { name: "Travel", icon: Plane },
  { name: "Tech", icon: Laptop },
  { name: "Art", icon: Palette },
  { name: "Movies", icon: Film },
  { name: "Sports", icon: Trophy },
  { name: "Books", icon: Book },
  { name: "Food", icon: Utensils },
  { name: "Fashion", icon: Shirt },
];

// Unique Logo Component
const AppLogo = ({ className }: { className?: string }) => (
  <div className={cn("flex items-center gap-2", className)}>
    <div className="relative w-10 h-10">
      <div className="absolute inset-0 bg-cyan-500 rounded-lg rotate-6 shadow-[0_0_15px_rgba(34,211,238,0.5)]" />
      <div className="absolute inset-0 bg-violet-600 rounded-lg -rotate-3 opacity-80 shadow-[0_0_15px_rgba(168,85,247,0.5)]" />
      <div className="absolute inset-0 bg-black border-2 border-cyan-500 rounded-lg flex items-center justify-center">
        <Video className="w-6 h-6 text-violet-400" />
      </div>
    </div>
    <span className="text-2xl font-black tracking-tighter text-white">
      Vibe<span className="text-cyan-400">Connect</span>
    </span>
  </div>
);

export default function App() {
  // Auth State
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<any>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [authForm, setAuthForm] = useState({ email: "", password: "", username: "", interests: [] as string[] });
  const [authError, setAuthError] = useState<string | null>(null);

  // App State
  const [socket, setSocket] = useState<Socket | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [messages, setMessages] = useState<{ text: string; sender: "me" | "them" }[]>([]);
  const [inputText, setInputText] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  
  // Permission State
  const [needsPermissions, setNeedsPermissions] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  
  // Partner State
  const [partnerProfile, setPartnerProfile] = useState<UserProfile | null>(null);
  const [friendRequestSent, setFriendRequestSent] = useState(false);
  const [friendRequestReceived, setFriendRequestReceived] = useState(false);
  const [showPremium, setShowPremium] = useState(false);
  const [showFriendModal, setShowFriendModal] = useState(false);
  const [showRewardModal, setShowRewardModal] = useState(false);
  const [showProfilePage, setShowProfilePage] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ old: "", new: "" });
  const [dailyReward, setDailyReward] = useState<{ streak: number; claimedToday: boolean; schedule: { day: number; reward: string; tokens: number }[]; currentReward: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'chat' | 'friends' | 'history'>('chat');
  const [friendsList, setFriendsList] = useState<UserProfile[]>([]);
  const [historyList, setHistoryList] = useState<(UserProfile & { timestamp: number })[]>([]);

  // Video Settings State
  const [videoResolution, setVideoResolution] = useState<'360p' | '480p' | '720p' | '1080p'>('720p');
  const [bandwidthLimit, setBandwidthLimit] = useState<number>(1000); // in kbps
  const [showSettings, setShowSettings] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const partnerIdRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const requestMedia = useCallback(async () => {
    try {
      setPermissionError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("BrowserNotSupported");
      }

      // Stop existing tracks if any
      if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
      }

      const resolutionConstraints = {
        '360p': { width: { ideal: 640 }, height: { ideal: 360 } },
        '480p': { width: { ideal: 854 }, height: { ideal: 480 } },
        '720p': { width: { ideal: 1280 }, height: { ideal: 720 } },
        '1080p': { width: { ideal: 1920 }, height: { ideal: 1080 } },
      };

      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { ...resolutionConstraints[videoResolution], facingMode: "user" }, 
        audio: true 
      });
      setLocalStream(stream);
      setNeedsPermissions(false);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(console.error);
      }

      // If already in a call, replace the tracks
      if (peerConnection.current && isConnected) {
        const senders = peerConnection.current.getSenders();
        stream.getTracks().forEach(newTrack => {
          const sender = senders.find(s => s.track?.kind === newTrack.kind);
          if (sender) {
            sender.replaceTrack(newTrack);
            if (newTrack.kind === 'video') {
              const params = sender.getParameters();
              if (!params.encodings) params.encodings = [{}];
              params.encodings[0].maxBitrate = bandwidthLimit * 1000;
              sender.setParameters(params).catch(console.error);
            }
          }
        });
      }
    } catch (err: any) {
      console.error("Error accessing media devices:", err);
      const isIframe = window.self !== window.top;
      
      if (err.message === "BrowserNotSupported") {
        setPermissionError("Your browser doesn't support camera access. Try using Chrome or Firefox.");
      } else if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        setPermissionError(
          isIframe 
            ? "Camera access is blocked by the preview window's security policy. You MUST open the app in a new tab to grant permissions."
            : "Camera access was denied. Please click the lock icon in your address bar, reset permissions to 'Allow', and refresh the page."
        );
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        setPermissionError("No camera or microphone found. Please connect your hardware.");
      } else {
        setPermissionError("Could not access camera. This is often a security restriction in preview windows. Opening in a new tab usually fixes this.");
      }
    }
  }, []);

  const cleanupPeerConnection = useCallback(() => {
    if (peerConnection.current) {
      peerConnection.current.onicecandidate = null;
      peerConnection.current.ontrack = null;
      peerConnection.current.close();
      peerConnection.current = null;
    }
    setRemoteStream(null);
    setIsConnected(false);
    partnerIdRef.current = null;
    setPartnerProfile(null);
    setFriendRequestSent(false);
    setFriendRequestReceived(false);
  }, []);

  const createPeerConnection = useCallback((targetId: string, socketInstance: Socket) => {
    cleanupPeerConnection();
    const pc = new RTCPeerConnection(ICE_SERVERS);
    peerConnection.current = pc;
    partnerIdRef.current = targetId;
    pc.onicecandidate = (event) => {
      if (event.candidate) socketInstance.emit("signal", { to: targetId, signal: { candidate: event.candidate } });
    };
    pc.ontrack = (event) => setRemoteStream(event.streams[0]);
    if (localStream) {
      localStream.getTracks().forEach((track) => {
        const sender = pc.addTrack(track, localStream);
        if (track.kind === 'video') {
          const params = sender.getParameters();
          if (!params.encodings) params.encodings = [{}];
          params.encodings[0].maxBitrate = bandwidthLimit * 1000;
          sender.setParameters(params).catch(console.error);
        }
      });
    }
    return pc;
  }, [localStream, cleanupPeerConnection, bandwidthLimit]);

  // Update bandwidth limit on the fly
  useEffect(() => {
    if (peerConnection.current && isConnected) {
      const senders = peerConnection.current.getSenders();
      const videoSender = senders.find(s => s.track?.kind === 'video');
      if (videoSender) {
        const params = videoSender.getParameters();
        if (!params.encodings) params.encodings = [{}];
        params.encodings[0].maxBitrate = bandwidthLimit * 1000;
        videoSender.setParameters(params).catch(console.error);
      }
    }
  }, [bandwidthLimit, isConnected]);

  // Update resolution on the fly
  useEffect(() => {
    if (localStream) {
      requestMedia();
    }
  }, [videoResolution]);

  const findNext = useCallback(() => {
    if (!socket || !user) return;
    if (user.tokens <= 0) {
      setShowPremium(true);
      return;
    }
    cleanupPeerConnection();
    setMessages([]);
    setIsWaiting(true);
    socket.emit("find-partner");
  }, [socket, user, cleanupPeerConnection]);

  const stopCall = useCallback(() => {
    if (socket && isConnected) {
      socket.emit("find-partner"); // This will trigger disconnect for partner
    }
    cleanupPeerConnection();
    setIsWaiting(false);
  }, [socket, isConnected, cleanupPeerConnection]);

  useEffect(() => {
    const newSocket = io();
    setSocket(newSocket);

    newSocket.on("auth-success", (data: UserProfile) => {
      setUser(data);
      setAuthError(null);
    });

    newSocket.on("user-data", (data: UserProfile) => setUser(data));
    newSocket.on("online-count", (count) => setOnlineCount(count));
    newSocket.on("waiting", () => { setIsWaiting(true); setIsConnected(false); });
    
    newSocket.on("paired", async ({ partnerId, partnerProfile, initiate }) => {
      setIsWaiting(false);
      setIsConnected(true);
      setPartnerProfile(partnerProfile);
      new Audio("https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3").play().catch(() => {});
      const pc = createPeerConnection(partnerId, newSocket);
      if (initiate) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        newSocket.emit("signal", { to: partnerId, signal: { sdp: offer } });
      }
    });

    newSocket.on("signal", async ({ from, signal }) => {
      if (!peerConnection.current || partnerIdRef.current !== from) return;
      if (signal.sdp) {
        await peerConnection.current.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === "offer") {
          const answer = await peerConnection.current.createAnswer();
          await peerConnection.current.setLocalDescription(answer);
          newSocket.emit("signal", { to: from, signal: { sdp: answer } });
        }
      } else if (signal.candidate) {
        await peerConnection.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    });

    newSocket.on("chat-message", (text) => {
      setMessages(prev => [...prev, { text, sender: "them" }]);
      new Audio("https://assets.mixkit.co/active_storage/sfx/2354/2354-preview.mp3").play().catch(() => {});
    });
    
    newSocket.on("typing", (isTyping) => setIsPartnerTyping(isTyping));

    newSocket.on("partner-disconnected", () => {
      cleanupPeerConnection();
      setMessages(prev => [...prev, { text: "Stranger disconnected.", sender: "them" }]);
    });

    newSocket.on("friend-request-received", () => {
      setFriendRequestReceived(true);
      setShowFriendModal(true);
    });
    newSocket.on("friend-added", ({ partnerProfile }) => {
      setFriendRequestSent(false);
      setFriendRequestReceived(false);
      if (partnerProfile) setFriendsList(prev => [...prev, partnerProfile]);
    });

    newSocket.on("friends-list", (list: UserProfile[]) => setFriendsList(list));
    newSocket.on("history-list", (list: (UserProfile & { timestamp: number })[]) => setHistoryList(list));
    newSocket.on("daily-reward", (reward: any) => {
      setDailyReward(reward);
      if (reward.claimedToday) {
        setShowRewardModal(true);
      }
    });
    newSocket.on("error", (msg) => {
      if (msg.includes("tokens")) setShowPremium(true);
      else setAuthError(msg);
    });

    newSocket.on("account-deleted", () => {
      setUser(null);
      setShowProfilePage(false);
      localStorage.removeItem("vibe_user");
    });

    newSocket.on("success", (msg) => {
      alert(msg);
    });

    return () => {
      newSocket.disconnect();
      cleanupPeerConnection();
      localStream?.getTracks().forEach(track => track.stop());
    };
  }, [createPeerConnection, localStream, cleanupPeerConnection]);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fireUser) => {
      setFirebaseUser(fireUser || null);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (firebaseUser && socket) {
      socket.emit("firebase-auto-login", {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: firebaseUser.displayName,
        photoURL: firebaseUser.photoURL
      });
    }
  }, [firebaseUser, socket]);

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    if (isRegistering) {
      socket?.emit("register", authForm);
    } else {
      socket?.emit("login", { email: authForm.email, password: authForm.password });
    }
  };

  const sendMessage = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() || !socket || !isConnected) return;
    socket.emit("chat-message", inputText);
    socket.emit("typing", false);
    setMessages(prev => [...prev, { text: inputText, sender: "me" }]);
    setInputText("");
  };

  const handleTyping = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputText(e.target.value);
    if (socket && isConnected) {
      socket.emit("typing", e.target.value.length > 0);
    }
  };

  const reportUser = () => {
    if (socket && isConnected) {
      if (confirm("Are you sure you want to report this user for inappropriate behavior?")) {
        socket.emit("report-user");
      }
    }
  };

  const sendFriendRequest = () => {
    if (!socket || !isConnected) return;
    socket.emit("send-friend-request");
    setFriendRequestSent(true);
  };

  const acceptFriendRequest = () => {
    if (!socket) return;
    socket.emit("accept-friend-request");
    setShowFriendModal(false);
  };

  enum ClientOperationType {
    CREATE = 'create',
    UPDATE = 'update',
    DELETE = 'delete',
    LIST = 'list',
    GET = 'get',
    WRITE = 'write',
  }

  interface ClientFirestoreErrorInfo {
    error: string;
    operationType: ClientOperationType;
    path: string | null;
    authInfo: {
      userId?: string | null;
      email?: string | null;
      emailVerified?: boolean | null;
      isAnonymous?: boolean | null;
      tenantId?: string | null;
      providerInfo?: {
        providerId?: string | null;
        email?: string | null;
      }[];
    }
  }

  function handleClientFirestoreError(error: unknown, operationType: ClientOperationType, path: string | null) {
    const errInfo: ClientFirestoreErrorInfo = {
      error: error instanceof Error ? error.message : String(error),
      authInfo: {
        userId: auth.currentUser?.uid,
        email: auth.currentUser?.email,
        emailVerified: auth.currentUser?.emailVerified,
        isAnonymous: auth.currentUser?.isAnonymous,
        tenantId: auth.currentUser?.tenantId,
        providerInfo: auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || []
      },
      operationType,
      path
    };
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }

  const handleGoogleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const result = await signInWithPopup(auth, provider);
      const fireUser = result.user;
      
      if (fireUser) {
        setFirebaseUser(fireUser);
        if (socket) {
          socket.emit("firebase-auto-login", {
            uid: fireUser.uid,
            email: fireUser.email,
            displayName: fireUser.displayName,
            photoURL: fireUser.photoURL
          });
        }
      }
    } catch (err: any) {
      console.error("Google Auth error:", err);
      alert("Google Sign-in failed: " + err.message);
    }
  };

  const updateProfile = (username: string, interests: string[]) => {
    socket?.emit("update-profile", { username, interests });
  };

  const changePassword = (e: React.FormEvent) => {
    e.preventDefault();
    socket?.emit("change-password", { oldPassword: passwordForm.old, newPassword: passwordForm.new });
    setShowPasswordModal(false);
    setPasswordForm({ old: "", new: "" });
  };

  const removeFriend = (friendId: string) => {
    if (confirm("Are you sure you want to remove this friend?")) {
      socket?.emit("remove-friend", friendId);
    }
  };

  const deleteAccount = () => {
    if (confirm("WARNING: This will permanently delete your account and all data. Proceed?")) {
      socket?.emit("delete-account");
    }
  };

  const logout = () => {
    signOut(auth).catch(console.error);
    setUser(null);
    setShowProfilePage(false);
    socket?.disconnect();
    window.location.reload();
  };

  const handleGuestLogin = () => {
    socket?.emit("guest-login");
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center p-4 overflow-y-auto">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-violet-600/20 blur-[120px] rounded-full animate-pulse" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-cyan-600/20 blur-[120px] rounded-full animate-pulse delay-1000" />
        </div>
        
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-white/5 border border-white/10 p-8 rounded-[32px] shadow-2xl relative z-10 backdrop-blur-xl"
        >
          <div className="flex flex-col items-center text-center mb-10">
            <AppLogo className="mb-6" />
            <h1 className="text-3xl font-black tracking-tight mb-2 text-white">
              {isRegistering ? "Create Account" : "Welcome Back"}
            </h1>
            <p className="text-zinc-400 text-sm font-medium">
              {isRegistering ? "Join VibeConnect to meet new people" : "Login to start connecting with strangers"}
            </p>
          </div>

          <form onSubmit={handleAuth} className="space-y-4">
            {isRegistering && (
              <div className="space-y-4">
                <div className="relative">
                  <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
                  <input 
                    type="text" 
                    placeholder="Username"
                    required
                    className="w-full pl-12 pr-4 h-14 bg-white/5 border border-white/10 rounded-2xl focus:outline-none focus:border-violet-500 transition-all text-white"
                    value={authForm.username}
                    onChange={e => setAuthForm({...authForm, username: e.target.value})}
                  />
                </div>
                
                <div className="p-4 bg-white/5 border border-white/10 rounded-2xl">
                  <p className="text-xs font-black uppercase tracking-widest text-zinc-500 mb-3">Select Interests</p>
                  <div className="flex flex-wrap gap-2">
                    {AVAILABLE_INTERESTS.map((interest) => (
                      <button
                        key={interest.name}
                        type="button"
                        onClick={() => {
                          const current = authForm.interests;
                          if (current.includes(interest.name)) {
                            setAuthForm({...authForm, interests: current.filter(i => i !== interest.name)});
                          } else {
                            setAuthForm({...authForm, interests: [...current, interest.name]});
                          }
                        }}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all border",
                          authForm.interests.includes(interest.name)
                            ? "bg-cyan-500 border-cyan-500 text-black shadow-lg shadow-cyan-500/20"
                            : "bg-white/5 border-white/10 text-zinc-400 hover:border-white/20"
                        )}
                      >
                        <interest.icon className="w-3.5 h-3.5" />
                        {interest.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
              <input 
                type="email" 
                placeholder="Email Address"
                required
                className="w-full pl-12 pr-4 h-14 bg-white/5 border border-white/10 rounded-2xl focus:outline-none focus:border-violet-500 transition-all text-white"
                value={authForm.email}
                onChange={e => setAuthForm({...authForm, email: e.target.value})}
              />
            </div>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
              <input 
                type="password" 
                placeholder="Password"
                required
                className="w-full pl-12 pr-4 h-14 bg-white/5 border border-white/10 rounded-2xl focus:outline-none focus:border-violet-500 transition-all text-white"
                value={authForm.password}
                onChange={e => setAuthForm({...authForm, password: e.target.value})}
              />
            </div>

            {authError && (
              <div className="flex items-center gap-2 p-3 bg-red-500/10 text-red-500 rounded-xl text-xs font-bold border border-red-500/20">
                <AlertCircle className="w-4 h-4" />
                {authError}
              </div>
            )}

            <button 
              type="submit"
              className="w-full h-14 bg-violet-600 text-white rounded-2xl font-bold hover:bg-violet-500 transition-all active:scale-95 shadow-lg shadow-violet-600/20"
            >
              {isRegistering ? "Register" : "Login"}
            </button>

            <div className="relative my-8">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10"></div>
              </div>
              <div className="relative flex justify-center text-[10px] uppercase font-black tracking-widest">
                <span className="bg-[#050505] px-4 text-zinc-500">Or continue with</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <button 
                type="button"
                onClick={handleGoogleLogin}
                className="flex items-center justify-center gap-3 h-14 bg-white/5 border border-white/10 rounded-2xl font-bold hover:bg-white/10 transition-all active:scale-95 text-white"
              >
                <div className="w-5 h-5 flex items-center justify-center">
                  <svg viewBox="0 0 24 24" className="w-full h-full">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                  </svg>
                </div>
                Google
              </button>
              <button 
                type="button"
                onClick={handleGuestLogin}
                className="flex items-center justify-center gap-3 h-14 bg-zinc-900 text-white rounded-2xl font-bold hover:bg-zinc-800 transition-all active:scale-95"
              >
                <UserIcon className="w-5 h-5" />
                Guest
              </button>
            </div>
          </form>

          <div className="mt-6 text-center">
            <button 
              onClick={() => { setIsRegistering(!isRegistering); setAuthError(null); }}
              className="text-sm font-bold text-cyan-400 hover:text-cyan-300 transition-colors"
            >
              {isRegistering ? "Already have an account? Login" : "Don't have an account? Register"}
            </button>
          </div>

          <p className="mt-8 text-center text-[10px] text-zinc-500 uppercase tracking-widest font-black">
            Secure & Encrypted Connection
          </p>
        </motion.div>
      </div>
    );
  }

  // Permission Screen
  if (needsPermissions) {
    return (
      <div className="min-h-screen bg-[#050505] flex items-center justify-center p-4 overflow-y-auto">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-violet-600/20 blur-[120px] rounded-full animate-pulse" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-cyan-600/20 blur-[120px] rounded-full animate-pulse delay-1000" />
        </div>

        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md bg-white/5 border border-white/10 p-10 rounded-[40px] shadow-2xl text-center backdrop-blur-xl relative z-10"
        >
          <div className="w-20 h-20 bg-violet-500/10 rounded-full flex items-center justify-center mx-auto mb-8 border border-violet-500/20">
            <Shield className="w-10 h-10 text-violet-500" />
          </div>
          <h2 className="text-3xl font-black mb-4 text-white">Permissions Required</h2>
          <p className="text-zinc-400 mb-10 leading-relaxed">
            VibeConnect needs access to your camera and microphone to start video calls. We never record your calls.
          </p>
          
          {permissionError && (
            <div className="mb-8 p-6 bg-red-500/10 text-red-500 rounded-[24px] text-sm font-bold flex flex-col items-center gap-4 border border-red-500/20">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-6 h-6 flex-shrink-0" />
                <span className="text-left">{permissionError}</span>
              </div>
              
              <button
                onClick={() => window.open(window.location.href, '_blank')}
                className="w-full py-3 bg-red-600 text-white rounded-xl hover:bg-red-700 transition-all flex items-center justify-center gap-2 shadow-lg shadow-red-600/20"
              >
                <SkipForward className="w-4 h-4" />
                Fix: Open in New Tab
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3">
            <button
              onClick={requestMedia}
              className="w-full py-5 bg-violet-600 text-white font-black rounded-2xl hover:bg-violet-500 transition-all shadow-xl shadow-violet-600/20 flex items-center justify-center gap-3"
            >
              <CheckCircle2 className="w-6 h-6" />
              Grant Permissions
            </button>

            <button
              onClick={() => setNeedsPermissions(false)}
              className="w-full py-4 bg-white/5 border border-white/10 hover:border-white/20 text-neutral-200 font-bold rounded-2xl hover:bg-white/10 transition-all flex items-center justify-center gap-2"
            >
              Skip and Enter Lobby (Text-Only Mode)
            </button>
            
            <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-black mt-4">
              Quick Tip: Click the lock icon in your browser address bar to reset permissions
            </p>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050505] text-zinc-100 font-sans selection:bg-blue-500/30 overflow-y-auto">
      {/* Background Glows */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-violet-600/20 blur-[120px] rounded-full animate-pulse" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-cyan-600/20 blur-[120px] rounded-full animate-pulse delay-1000" />
      </div>

      {/* Header */}
      <header className="h-20 border-b border-white/5 flex items-center justify-between px-8 bg-black/40 backdrop-blur-xl sticky top-0 z-50">
        <AppLogo />
        
        <div className="flex items-center gap-4">
          <button 
            onClick={() => setShowRewardModal(true)}
            className="flex items-center gap-2 bg-lime-500/10 border border-lime-500/20 px-4 py-2 rounded-xl hover:bg-lime-500/20 transition-all group"
          >
            <Gift className="w-4 h-4 text-lime-500 group-hover:scale-110 transition-transform" />
            <span className="text-sm font-bold text-lime-500 hidden sm:inline">Daily Rewards</span>
          </button>

          <button 
            onClick={() => setShowPremium(true)}
            className="flex items-center gap-2 bg-cyan-500/10 border border-cyan-500/20 px-4 py-2 rounded-xl hover:bg-cyan-500/20 transition-all group"
          >
            <Zap className="w-4 h-4 text-cyan-500 group-hover:scale-110 transition-transform" />
            <span className="text-sm font-bold text-cyan-500">{user.tokens} Tokens</span>
          </button>

          <button 
            onClick={() => setShowSettings(true)}
            className="p-2 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-all text-zinc-400 hover:text-white"
            title="Call Settings"
          >
            <Settings className="w-5 h-5" />
          </button>
          
          <div className="h-8 w-[1px] bg-white/10 mx-2" />
          
          <div className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity" onClick={() => setShowProfilePage(true)}>
              <div className="relative">
                <img src={user.photoURL} alt="Me" className="w-10 h-10 rounded-xl border border-white/10 shadow-lg" />
                <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-lime-500 rounded-full border-2 border-black" />
              </div>
              <div className="hidden md:block">
                <p className="text-sm font-bold leading-none mb-1 text-white">{user.username}</p>
                <p className="text-[10px] text-cyan-400 uppercase tracking-widest font-black">Live Now</p>
              </div>
          </div>
        </div>
      </header>

      <main className="max-w-[1800px] mx-auto p-4 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:h-[calc(100vh-5rem)] overflow-y-auto lg:overflow-hidden">
        {/* Video Section */}
        <div className="lg:col-span-8 flex flex-col gap-6 relative z-10 overflow-y-auto lg:h-full scrollbar-hide">
          <div className="flex-shrink-0 grid grid-cols-1 md:grid-cols-2 gap-6 min-h-[400px]">
            {/* Remote Video */}
            <div className="relative bg-zinc-900 rounded-[32px] overflow-hidden border border-white/10 shadow-2xl group">
              <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
              
              {!isConnected && !isWaiting && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-md">
                  <motion.div 
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="w-24 h-24 bg-violet-500/10 rounded-full flex items-center justify-center mb-8 border border-violet-500/20"
                  >
                    <VideoOff className="w-10 h-10 text-violet-400" />
                  </motion.div>
                  <h2 className="text-2xl font-black text-white mb-2">Ready to Connect?</h2>
                  <p className="text-zinc-400 font-medium mb-10">Meet amazing people from around the world</p>
                  <button
                    onClick={findNext}
                    className="px-12 py-5 bg-violet-600 text-white font-black rounded-2xl hover:bg-violet-500 transition-all active:scale-95 shadow-2xl shadow-violet-600/40 flex items-center gap-3 group"
                  >
                    <Zap className="w-5 h-5 group-hover:animate-bounce" />
                    Start Matching
                  </button>
                </div>
              )}
              
              {isWaiting && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-md">
                  <div className="relative mb-8">
                    <div className="w-24 h-24 border-4 border-white/5 border-t-violet-500 rounded-full animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Search className="w-8 h-8 text-violet-500 animate-pulse" />
                    </div>
                  </div>
                  <p className="text-white font-black text-2xl tracking-tight animate-pulse">Searching for a vibe...</p>
                  <p className="text-zinc-400 text-sm mt-2 font-medium">Matching you with someone interesting</p>
                </div>
              )}

              {isConnected && partnerProfile && (
                <div className="absolute top-6 left-6 right-6 flex items-start justify-between pointer-events-none">
                  <div className="flex flex-col gap-3 pointer-events-auto">
                    <div className="flex items-center gap-3 p-3 bg-white/90 backdrop-blur-xl rounded-2xl border border-zinc-200 shadow-lg">
                      <img src={partnerProfile.photoURL} alt="Stranger" className="w-10 h-10 rounded-xl border border-zinc-100" />
                      <div>
                        <p className="text-sm font-bold leading-none mb-1 text-zinc-900">{partnerProfile.username}</p>
                        <p className="text-[10px] text-cyan-500 uppercase tracking-widest font-black">Stranger</p>
                      </div>
                    </div>
                    
                    {partnerProfile.interests && partnerProfile.interests.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-w-[200px]">
                        {partnerProfile.interests.map(interest => (
                          <span key={interest} className="px-2 py-1 bg-zinc-900/80 backdrop-blur-md text-white text-[10px] font-black rounded-lg uppercase tracking-tighter">
                            #{interest}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 pointer-events-auto">
                    {!friendRequestSent && (
                      <button
                        onClick={sendFriendRequest}
                        className="p-3 bg-violet-600 text-white rounded-2xl hover:bg-violet-700 transition-all shadow-xl shadow-violet-600/20 flex items-center gap-2"
                      >
                        <UserPlus2 className="w-5 h-5" />
                        <span className="text-xs font-black uppercase tracking-widest hidden md:block">Add Friend</span>
                      </button>
                    )}
                    {friendRequestSent && (
                      <div className="p-3 bg-lime-500 text-white rounded-2xl shadow-xl flex items-center gap-2">
                        <Check className="w-5 h-5" />
                        <span className="text-xs font-black uppercase tracking-widest hidden md:block">Request Sent</span>
                      </div>
                    )}
                    <button
                      onClick={reportUser}
                      className="p-3 bg-white text-zinc-400 hover:text-cyan-600 hover:bg-cyan-50 rounded-2xl transition-all border border-zinc-200 shadow-lg flex items-center gap-2"
                    >
                      <Flag className="w-5 h-5" />
                      <span className="text-xs font-black uppercase tracking-widest hidden md:block">Report</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Local Video */}
            <div className="relative bg-black/40 backdrop-blur-xl rounded-[32px] overflow-hidden border border-white/10 shadow-2xl">
              <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover -scale-x-100" />
              
              <div className="absolute bottom-6 left-6 flex items-center gap-3 p-3 bg-white/90 backdrop-blur-xl rounded-2xl border border-zinc-200 shadow-lg">
                <img src={user.photoURL} alt="Me" className="w-8 h-8 rounded-lg border border-zinc-100" />
                <span className="text-xs font-black uppercase tracking-widest text-zinc-900">You</span>
              </div>
              
              <div className="absolute bottom-6 right-6 flex items-center gap-3">
                <button
                  onClick={findNext}
                  className="p-4 bg-violet-600 border border-violet-700 text-white rounded-2xl hover:bg-violet-500 transition-all shadow-xl shadow-violet-600/20 flex items-center gap-2 group"
                  title="Find Next Stranger"
                >
                  <SkipForward className="w-6 h-6 group-hover:translate-x-0.5 transition-transform" />
                  <span className="text-xs font-black uppercase tracking-widest hidden md:block">Next</span>
                </button>
                <button
                  onClick={() => {
                    if (!localStream) {
                      requestMedia();
                    } else {
                      localStream.getAudioTracks().forEach(t => t.enabled = !t.enabled);
                      setIsMuted(!isMuted);
                    }
                  }}
                  className={cn(
                    "p-4 rounded-2xl border transition-all shadow-xl",
                    isMuted ? "bg-cyan-500 border-cyan-600 text-white" : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                  )}
                >
                  {isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                </button>
                <button
                  onClick={() => {
                    if (!localStream) {
                      requestMedia();
                    } else {
                      localStream.getVideoTracks().forEach(t => t.enabled = !t.enabled);
                      setIsVideoOff(!isVideoOff);
                    }
                  }}
                  className={cn(
                    "p-4 rounded-2xl border transition-all shadow-xl",
                    isVideoOff ? "bg-cyan-500 border-cyan-600 text-white" : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                  )}
                >
                  {isVideoOff ? <VideoOff className="w-6 h-6" /> : <Video className="w-6 h-6" />}
                </button>
              </div>
            </div>
          </div>

          {/* Action Bar */}
          <div className="bg-white/5 backdrop-blur-xl p-6 rounded-[32px] border border-white/10 flex items-center justify-between shadow-2xl">
            <div className="flex items-center gap-4">
              <button
                onClick={findNext}
                disabled={isWaiting}
                className="flex items-center gap-3 px-10 py-4 bg-violet-600 text-white font-black rounded-2xl hover:bg-violet-500 disabled:opacity-50 transition-all active:scale-95 shadow-xl shadow-violet-600/20 group"
              >
                <SkipForward className="w-6 h-6 group-hover:translate-x-1 transition-transform" />
                Next Stranger
              </button>
              {(isConnected || isWaiting) && (
                <button
                  onClick={stopCall}
                  className="flex items-center gap-3 px-10 py-4 bg-white/10 text-white font-black rounded-2xl hover:bg-cyan-600 transition-all active:scale-95 border border-white/10"
                >
                  <CircleStop className="w-6 h-6" />
                  Stop
                </button>
              )}
            </div>
            
            <div className="flex items-center gap-6">
              <div className="flex items-center gap-2 text-zinc-400 text-sm font-bold bg-white/5 px-4 py-2 rounded-full border border-white/5">
                <div className="w-2 h-2 bg-lime-500 rounded-full animate-ping" />
                <span>{onlineCount} Online</span>
              </div>
            </div>
          </div>
        </div>

        {/* Chat & Friends Section */}
        <div className="lg:col-span-4 flex flex-col bg-white/5 backdrop-blur-xl rounded-[32px] border border-white/10 overflow-hidden shadow-2xl relative z-10 lg:h-full">
          <div className="flex border-b border-white/10 bg-black/20">
            <button 
              onClick={() => setActiveTab('chat')}
              className={cn(
                "flex-1 p-6 flex items-center justify-center gap-3 transition-all",
                activeTab === 'chat' ? "bg-violet-600/10 text-violet-400 border-b-2 border-violet-500" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              <MessageSquare className="w-5 h-5" />
              <span className="font-black text-sm uppercase tracking-widest">Chat</span>
            </button>
            <button 
              onClick={() => setActiveTab('friends')}
              className={cn(
                "flex-1 p-6 flex items-center justify-center gap-3 transition-all",
                activeTab === 'friends' ? "bg-cyan-600/10 text-cyan-400 border-b-2 border-cyan-500" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              <Users className="w-5 h-5" />
              <span className="font-black text-sm uppercase tracking-widest">Friends</span>
            </button>
            <button 
              onClick={() => setActiveTab('history')}
              className={cn(
                "flex-1 p-6 flex items-center justify-center gap-3 transition-all",
                activeTab === 'history' ? "bg-white/5 text-white border-b-2 border-white" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              <Clock className="w-5 h-5" />
              <span className="font-black text-sm uppercase tracking-widest">History</span>
            </button>
          </div>

          {activeTab === 'chat' ? (
            <>
              <div className="flex-1 overflow-y-auto p-6 space-y-6 scrollbar-hide">
                <AnimatePresence initial={false}>
                  {messages.map((msg, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      className={cn("flex", msg.sender === "me" ? "justify-end" : "justify-start")}
                    >
                      <div className={cn(
                        "max-w-[85%] px-5 py-3 rounded-2xl text-sm font-medium leading-relaxed shadow-sm",
                        msg.sender === "me"
                          ? "bg-violet-600 text-white"
                          : "bg-zinc-100 text-zinc-800 border border-zinc-200"
                      )}>
                        {msg.text}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={sendMessage} className="p-6 bg-black/20 border-t border-white/10">
                <div className="relative">
                  {isPartnerTyping && (
                    <div className="absolute -top-10 left-0 flex items-center gap-2 px-3 py-1.5 bg-white/10 backdrop-blur-md rounded-full border border-white/10 animate-bounce">
                      <div className="flex gap-1">
                        <div className="w-1.5 h-1.5 bg-cyan-400 rounded-full animate-pulse" />
                        <div className="w-1.5 h-1.5 bg-cyan-400 rounded-full animate-pulse delay-75" />
                        <div className="w-1.5 h-1.5 bg-cyan-400 rounded-full animate-pulse delay-150" />
                      </div>
                      <span className="text-[10px] font-black text-white uppercase tracking-widest">Stranger is typing</span>
                    </div>
                  )}
                  <input
                    type="text"
                    value={inputText}
                    onChange={handleTyping}
                    placeholder={isConnected ? "Type your vibe..." : "Match to start chatting"}
                    disabled={!isConnected}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 pr-14 text-sm text-white focus:outline-none focus:border-violet-500 transition-all disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!isConnected || !inputText.trim()}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-violet-600 hover:text-violet-700 disabled:text-zinc-300 transition-colors"
                  >
                    <Send className="w-6 h-6" />
                  </button>
                </div>
              </form>
            </>
          ) : activeTab === 'friends' ? (
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {friendsList.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8">
                  <div className="w-16 h-16 bg-zinc-50 rounded-full flex items-center justify-center mb-4">
                    <Users className="w-8 h-8 text-zinc-200" />
                  </div>
                  <p className="text-zinc-400 font-bold">No friends yet.</p>
                </div>
              ) : (
                friendsList.map((friend) => (
                  <div key={friend.id} className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl hover:border-cyan-500 transition-all cursor-pointer group shadow-sm">
                    <div className="flex items-center gap-3">
                      <img src={friend.photoURL} alt={friend.username} className="w-10 h-10 rounded-xl" />
                      <div>
                        <p className="text-sm font-bold text-white">{friend.username}</p>
                        <p className="text-[10px] text-cyan-400 font-black uppercase tracking-widest">Friend</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button className="p-2 text-zinc-500 hover:text-cyan-400 transition-colors">
                        <MessageSquare className="w-5 h-5" />
                      </button>
                      <button className="p-2 text-zinc-500 hover:text-red-400 transition-colors">
                        <Phone className="w-5 h-5" />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); removeFriend(friend.id); }}
                        className="p-2 text-zinc-500 hover:text-zinc-300 transition-colors"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {historyList.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-8">
                  <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-4 border border-white/10">
                    <Clock className="w-8 h-8 text-zinc-500" />
                  </div>
                  <p className="text-zinc-500 font-bold">No history yet.</p>
                </div>
              ) : (
                historyList.map((item) => (
                  <div key={item.id + item.timestamp} className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl hover:border-violet-500 transition-all cursor-pointer group shadow-sm">
                    <div className="flex items-center gap-3">
                      <img src={item.photoURL} alt={item.username} className="w-10 h-10 rounded-xl" />
                      <div>
                        <p className="text-sm font-bold text-white">{item.username}</p>
                        <p className="text-[10px] text-zinc-500 font-medium">{new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button className="p-2 text-zinc-500 hover:text-violet-400 transition-colors">
                        <MessageSquare className="w-5 h-5" />
                      </button>
                      <button className="p-2 text-zinc-500 hover:text-red-400 transition-colors">
                        <Phone className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>

      {/* Profile Page Overlay */}
      <AnimatePresence>
        {showProfilePage && (
          <motion.div 
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-0 z-[200] bg-[#050505] flex flex-col"
          >
            <div className="h-20 border-b border-white/5 flex items-center justify-between px-8 bg-black/40 backdrop-blur-xl">
              <div className="flex items-center gap-4">
                <button onClick={() => setShowProfilePage(false)} className="p-2 hover:bg-white/5 rounded-xl transition-colors">
                  <X className="w-6 h-6" />
                </button>
                <h2 className="text-xl font-black uppercase tracking-tighter">My Account</h2>
              </div>
              <button onClick={logout} className="flex items-center gap-2 px-4 py-2 bg-red-500/10 text-red-500 rounded-xl font-bold hover:bg-red-500/20 transition-all">
                <LogOutIcon className="w-4 h-4" />
                Logout
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-8">
              <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left Column: Profile Card */}
                <div className="lg:col-span-1 space-y-6">
                  <div className="bg-white/5 border border-white/10 rounded-[32px] p-8 text-center">
                    <div className="relative w-32 h-32 mx-auto mb-6">
                      <img src={user.photoURL} alt="Me" className="w-full h-full rounded-[40px] border-4 border-white/5 shadow-2xl" />
                      <button className="absolute -bottom-2 -right-2 p-3 bg-violet-600 rounded-2xl border-4 border-[#050505] shadow-xl hover:scale-110 transition-transform">
                        <Palette className="w-5 h-5" />
                      </button>
                    </div>
                    <h3 className="text-2xl font-black mb-1">{user.username}</h3>
                    <p className="text-zinc-500 text-sm font-medium mb-6">{user.email}</p>
                    
                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-black/40 p-4 rounded-2xl border border-white/5">
                        <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest mb-1">Tokens</p>
                        <p className="text-xl font-black text-cyan-500">{user.tokens}</p>
                      </div>
                      <div className="bg-black/40 p-4 rounded-2xl border border-white/5">
                        <p className="text-[10px] text-zinc-500 font-black uppercase tracking-widest mb-1">Friends</p>
                        <p className="text-xl font-black text-violet-500">{user.friends.length}</p>
                      </div>
                    </div>
                  </div>

                  <div className="bg-gradient-to-br from-violet-600/20 to-violet-900/20 border border-violet-500/20 rounded-[32px] p-8">
                    <div className="flex items-center gap-3 mb-4">
                      <Crown className="w-6 h-6 text-violet-400" />
                      <h4 className="font-black uppercase tracking-widest text-sm text-white">Premium Membership</h4>
                    </div>
                    <p className="text-zinc-400 text-sm mb-6 leading-relaxed font-medium">Unlock unlimited matching, HD video, and exclusive badges.</p>
                    <button 
                      onClick={() => setShowPremium(true)}
                      className="w-full py-4 bg-violet-600 text-white font-black rounded-2xl hover:bg-violet-500 transition-all shadow-xl shadow-violet-600/20"
                    >
                      Upgrade Now
                    </button>
                  </div>
                </div>

                {/* Right Column: Settings */}
                <div className="lg:col-span-2 space-y-6">
                  {/* Account Details */}
                  <div className="bg-white/5 border border-white/10 rounded-[32px] p-8">
                    <h4 className="text-lg font-black mb-6 flex items-center gap-3 text-white">
                      <UserCircle className="w-5 h-5 text-cyan-500" />
                      Account Details
                    </h4>
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                          <label className="text-[10px] text-zinc-500 font-black uppercase tracking-widest ml-1">Username</label>
                          <input 
                            type="text" 
                            defaultValue={user.username} 
                            className="w-full bg-black/40 border border-white/10 rounded-2xl px-5 py-4 text-sm text-white focus:border-violet-500 outline-none transition-all"
                            onBlur={(e) => updateProfile(e.target.value, user.interests)}
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] text-zinc-500 font-black uppercase tracking-widest ml-1">Email Address</label>
                          <input 
                            type="email" 
                            value={user.email} 
                            disabled
                            className="w-full bg-black/20 border border-white/5 rounded-2xl px-5 py-4 text-sm text-zinc-500 cursor-not-allowed"
                          />
                        </div>
                      </div>

                      <div className="space-y-3">
                        <label className="text-[10px] text-zinc-500 font-black uppercase tracking-widest ml-1">My Interests</label>
                        <div className="flex flex-wrap gap-2">
                          {AVAILABLE_INTERESTS.map((interest) => (
                            <button
                              key={interest.name}
                              onClick={() => {
                                const newInterests = user.interests.includes(interest.name)
                                  ? user.interests.filter(i => i !== interest.name)
                                  : [...user.interests, interest.name];
                                updateProfile(user.username, newInterests);
                              }}
                              className={cn(
                                "flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition-all",
                                user.interests.includes(interest.name)
                                  ? "bg-cyan-500 border-cyan-500 text-black"
                                  : "bg-white/5 border-white/10 text-zinc-400 hover:border-white/20"
                              )}
                            >
                              <interest.icon className="w-4 h-4" />
                              {interest.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Security */}
                  <div className="bg-white/5 border border-white/10 rounded-[32px] p-8">
                    <h4 className="text-lg font-black mb-6 flex items-center gap-3 text-white">
                      <Key className="w-5 h-5 text-lime-500" />
                      Security & Privacy
                    </h4>
                    <div className="space-y-4">
                      <button 
                        onClick={() => setShowPasswordModal(true)}
                        className="w-full flex items-center justify-between p-4 bg-black/40 border border-white/5 rounded-2xl hover:border-white/20 transition-all group"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-lime-500/10 rounded-xl flex items-center justify-center">
                            <Lock className="w-5 h-5 text-lime-500" />
                          </div>
                          <div className="text-left">
                            <p className="text-sm font-bold">Change Password</p>
                            <p className="text-[10px] text-zinc-500 font-medium">Update your account password</p>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-zinc-600 group-hover:text-white transition-colors" />
                      </button>

                      <button className="w-full flex items-center justify-between p-4 bg-black/40 border border-white/5 rounded-2xl hover:border-white/20 transition-all group">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 bg-cyan-500/10 rounded-xl flex items-center justify-center">
                            <Shield className="w-5 h-5 text-cyan-500" />
                          </div>
                          <div className="text-left">
                            <p className="text-sm font-bold">Two-Factor Auth</p>
                            <p className="text-[10px] text-zinc-500 font-medium">Add an extra layer of security</p>
                          </div>
                        </div>
                        <div className="bg-white/5 px-3 py-1 rounded-lg text-[10px] font-black uppercase text-zinc-500">Disabled</div>
                      </button>
                    </div>
                  </div>

                  {/* Danger Zone */}
                  <div className="bg-red-500/5 border border-red-500/10 rounded-[32px] p-8">
                    <h4 className="text-lg font-black mb-6 flex items-center gap-3 text-red-500">
                      <Trash className="w-5 h-5" />
                      Danger Zone
                    </h4>
                    <div className="flex flex-col md:flex-row items-center justify-between gap-6">
                      <div>
                        <p className="text-sm font-bold text-white">Delete Account</p>
                        <p className="text-xs text-zinc-500 font-medium mt-1">Once you delete your account, there is no going back. Please be certain.</p>
                      </div>
                      <button 
                        onClick={deleteAccount}
                        className="px-6 py-3 bg-red-600/10 text-red-500 border border-red-500/20 rounded-xl font-black text-sm hover:bg-red-600 hover:text-white transition-all whitespace-nowrap"
                      >
                        Delete Account
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Change Password Modal */}
      <AnimatePresence>
        {showPasswordModal && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-md"
              onClick={() => setShowPasswordModal(false)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#0a0a0a] border border-white/10 rounded-[40px] overflow-hidden shadow-2xl relative z-10 p-10"
            >
              <h3 className="text-2xl font-black text-white mb-6">Change Password</h3>
              <form onSubmit={changePassword} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[10px] text-zinc-500 font-black uppercase tracking-widest ml-1">Old Password</label>
                  <input 
                    type="password" 
                    required
                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-4 text-sm text-white outline-none focus:border-violet-500 transition-all"
                    value={passwordForm.old}
                    onChange={e => setPasswordForm({...passwordForm, old: e.target.value})}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] text-zinc-500 font-black uppercase tracking-widest ml-1">New Password</label>
                  <input 
                    type="password" 
                    required
                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-4 text-sm text-white outline-none focus:border-violet-500 transition-all"
                    value={passwordForm.new}
                    onChange={e => setPasswordForm({...passwordForm, new: e.target.value})}
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-4 bg-violet-600 text-white font-black rounded-2xl hover:bg-violet-500 transition-all shadow-xl shadow-violet-600/20 mt-4"
                >
                  Update Password
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Daily Reward Modal */}
      <AnimatePresence>
        {showRewardModal && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-violet-900/40 backdrop-blur-xl"
              onClick={() => setShowRewardModal(false)}
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#0a0a0a] border border-white/10 rounded-[40px] overflow-hidden shadow-2xl relative z-10 p-10 text-center"
            >
              <div className="w-24 h-24 bg-lime-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                <Gift className="w-12 h-12 text-lime-500 animate-bounce" />
              </div>
              
              {dailyReward ? (
                <>
                  <h3 className="text-2xl font-black text-white mb-2">
                    {dailyReward.claimedToday ? "Daily Reward Claimed!" : "Weekly Rewards"}
                  </h3>
                  <p className="text-zinc-500 mb-6 font-medium">
                    {dailyReward.claimedToday 
                      ? `Day ${dailyReward.streak} streak! You got ${dailyReward.currentReward}` 
                      : `Your current streak: ${dailyReward.streak} days`}
                  </p>
                  
                  <div className="grid grid-cols-4 gap-2 mb-8">
                    {dailyReward.schedule.map((item) => {
                      const isPast = item.day < dailyReward.streak;
                      const isToday = item.day === dailyReward.streak;
                      const isFuture = item.day > dailyReward.streak;
                      
                      return (
                        <div 
                          key={item.day}
                          className={cn(
                            "flex flex-col items-center p-2 rounded-xl border transition-all",
                            isToday 
                              ? "bg-lime-500/20 border-lime-500/50 shadow-[0_0_10px_rgba(132,204,22,0.2)]" 
                              : isPast 
                                ? "bg-white/5 border-white/10 opacity-50" 
                                : "bg-white/5 border-white/10"
                          )}
                        >
                          <span className="text-[8px] font-black uppercase text-zinc-500 mb-1">Day {item.day}</span>
                          <div className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center mb-1",
                            isToday ? "bg-lime-500 text-black" : "bg-white/10 text-white"
                          )}>
                            <Zap className="w-4 h-4" />
                          </div>
                          <span className={cn(
                            "text-[8px] font-bold",
                            isToday ? "text-lime-500" : "text-white"
                          )}>{item.tokens} T</span>
                        </div>
                      );
                    })}
                    <div className="flex flex-col items-center p-2 rounded-xl border bg-violet-500/20 border-violet-500/50">
                      <span className="text-[8px] font-black uppercase text-zinc-500 mb-1">Bonus</span>
                      <div className="w-8 h-8 rounded-lg bg-violet-500 text-white flex items-center justify-center mb-1">
                        <Crown className="w-4 h-4" />
                      </div>
                      <span className="text-[8px] font-bold text-violet-400">Surprise</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowRewardModal(false)}
                    className="w-full py-4 bg-lime-600 text-white font-black rounded-2xl hover:bg-lime-500 transition-all shadow-xl shadow-lime-600/20 flex items-center justify-center gap-2"
                  >
                    {dailyReward.claimedToday ? "Awesome!" : "Close"}
                  </button>
                </>
              ) : (
                <>
                  <h3 className="text-2xl font-black text-white mb-2">Already Claimed!</h3>
                  <p className="text-zinc-500 mb-8 font-medium">You've already claimed your reward for today. Come back tomorrow for more!</p>
                  <button
                    onClick={() => setShowRewardModal(false)}
                    className="w-full py-4 bg-white/10 text-white font-black rounded-2xl hover:bg-white/20 transition-all"
                  >
                    Got it!
                  </button>
                </>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Friend Request Modal */}
      <AnimatePresence>
        {showFriendModal && partnerProfile && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-zinc-900/60 backdrop-blur-md"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-full max-w-sm bg-[#0a0a0a] border border-white/10 rounded-[40px] overflow-hidden shadow-2xl relative z-10 p-10 text-center"
            >
              <div className="w-24 h-24 mx-auto mb-6 relative">
                <img src={partnerProfile.photoURL} alt="Partner" className="w-full h-full rounded-3xl border-4 border-violet-500/20" />
                <div className="absolute -bottom-2 -right-2 w-10 h-10 bg-cyan-500 rounded-2xl flex items-center justify-center border-4 border-[#0a0a0a]">
                  <UserPlus2 className="w-5 h-5 text-black" />
                </div>
              </div>
              
              <h3 className="text-2xl font-black text-white mb-2">Friend Request!</h3>
              <p className="text-zinc-500 mb-8 font-medium">
                <span className="text-cyan-400 font-bold">{partnerProfile.username}</span> wants to be your friend.
              </p>
              <div className="flex flex-col gap-3">
                <button
                  onClick={acceptFriendRequest}
                  className="w-full py-4 bg-cyan-500 text-black font-black rounded-2xl hover:bg-cyan-400 transition-all shadow-xl shadow-cyan-500/20 flex items-center justify-center gap-2"
                >
                  <Check className="w-5 h-5" />
                  Accept Request
                </button>
                <button
                  onClick={() => setShowFriendModal(false)}
                  className="w-full py-4 bg-white/5 text-zinc-400 font-black rounded-2xl hover:bg-white/10 transition-all flex items-center justify-center gap-2"
                >
                  <XCircle className="w-5 h-5" />
                  Maybe Later
                </button>
              </div>
              
              <p className="mt-6 text-[10px] text-lime-500 font-black uppercase tracking-widest">
                +2 Bonus Tokens for accepting
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

        {/* Settings Modal */}
        <AnimatePresence>
          {showSettings && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: 20 }}
                className="bg-zinc-900 border border-white/10 rounded-[32px] w-full max-w-md overflow-hidden shadow-2xl"
              >
                <div className="p-8 border-b border-white/10 flex items-center justify-between bg-gradient-to-r from-violet-600/10 to-cyan-600/10">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-violet-500/20 rounded-xl">
                      <Settings className="w-6 h-6 text-violet-400" />
                    </div>
                    <h2 className="text-xl font-black text-white uppercase tracking-tight">Call Settings</h2>
                  </div>
                  <button onClick={() => setShowSettings(false)} className="p-2 hover:bg-white/5 rounded-full transition-colors">
                    <X className="w-6 h-6 text-zinc-500" />
                  </button>
                </div>

                <div className="p-8 space-y-8">
                  {/* Resolution */}
                  <div className="space-y-4">
                    <label className="text-xs font-black uppercase tracking-widest text-zinc-500 flex items-center gap-2">
                      <Video className="w-4 h-4" />
                      Video Resolution
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      {(['360p', '480p', '720p', '1080p'] as const).map((res) => (
                        <button
                          key={res}
                          onClick={() => setVideoResolution(res)}
                          className={cn(
                            "py-3 px-4 rounded-2xl border font-bold transition-all text-sm",
                            videoResolution === res 
                              ? "bg-violet-600 border-violet-500 text-white shadow-lg shadow-violet-600/20" 
                              : "bg-white/5 border-white/5 text-zinc-400 hover:bg-white/10"
                          )}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                    <p className="text-[10px] text-zinc-500 font-medium">Higher resolution requires more bandwidth and processing power.</p>
                  </div>

                  {/* Bandwidth */}
                  <div className="space-y-4">
                    <label className="text-xs font-black uppercase tracking-widest text-zinc-500 flex items-center gap-2">
                      <Zap className="w-4 h-4" />
                      Bandwidth Limit (kbps)
                    </label>
                    <div className="space-y-4">
                      <input 
                        type="range" 
                        min="250" 
                        max="4000" 
                        step="250"
                        value={bandwidthLimit}
                        onChange={(e) => setBandwidthLimit(parseInt(e.target.value))}
                        className="w-full h-2 bg-white/5 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                      />
                      <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-zinc-500">
                        <span>Low (250)</span>
                        <span className="text-cyan-400 bg-cyan-500/10 px-2 py-1 rounded-md">{bandwidthLimit} kbps</span>
                        <span>High (4000)</span>
                      </div>
                    </div>
                    <p className="text-[10px] text-zinc-500 font-medium">Limit outgoing video bitrate to save data or improve stability on slow connections.</p>
                  </div>

                  <button
                    onClick={() => setShowSettings(false)}
                    className="w-full py-4 bg-white text-black font-black rounded-2xl hover:bg-zinc-200 transition-all active:scale-[0.98] uppercase tracking-widest text-sm"
                  >
                    Save Changes
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

      {/* Premium Modal */}
      <AnimatePresence>
        {showPremium && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowPremium(false)}
              className="absolute inset-0 bg-zinc-900/60 backdrop-blur-md"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="w-full max-w-2xl bg-[#0a0a0a] border border-white/10 rounded-[40px] overflow-hidden shadow-2xl relative z-10"
            >
              <button 
                onClick={() => setShowPremium(false)}
                className="absolute top-6 right-6 p-2 text-zinc-400 hover:text-white transition-colors"
              >
                <X className="w-6 h-6" />
              </button>

              <div className="p-10">
                <div className="flex items-center gap-4 mb-8">
                  <div className="w-14 h-14 bg-violet-600 rounded-2xl flex items-center justify-center shadow-lg shadow-violet-600/20">
                    <Crown className="w-8 h-8 text-white" />
                  </div>
                  <div>
                    <h2 className="text-3xl font-black tracking-tight text-white">Go Premium</h2>
                    <p className="text-zinc-500 font-medium">Unlock unlimited video calls and chats</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="p-8 bg-white/5 border border-white/10 rounded-3xl hover:border-cyan-500/50 transition-all group">
                    <p className="text-xs font-black uppercase tracking-widest text-zinc-500 mb-2">Monthly Plan</p>
                    <div className="flex items-baseline gap-1 mb-6">
                      <span className="text-4xl font-black text-white">₹59</span>
                      <span className="text-zinc-500 text-sm font-bold">/month</span>
                    </div>
                    <button className="w-full py-4 bg-white/10 text-white font-black rounded-2xl hover:bg-violet-600 transition-all">
                      Buy Now
                    </button>
                  </div>

                  <div className="p-8 bg-cyan-600 border border-cyan-600 rounded-3xl shadow-xl shadow-cyan-600/10 relative overflow-hidden">
                    <div className="absolute top-4 right-4 bg-white text-cyan-600 text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest">
                      Best Value
                    </div>
                    <p className="text-xs font-black uppercase tracking-widest text-white/60 mb-2">Yearly Plan</p>
                    <div className="flex items-baseline gap-1 mb-6">
                      <span className="text-4xl font-black text-white">₹499</span>
                      <span className="text-white/60 text-sm font-bold">/year</span>
                    </div>
                    <button className="w-full py-4 bg-white text-cyan-600 font-black rounded-2xl hover:bg-zinc-50 transition-all">
                      Buy Now
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
