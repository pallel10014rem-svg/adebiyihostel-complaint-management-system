/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard, 
  PlusCircle, 
  ListTodo, 
  LogOut, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  User as UserIcon,
  ChevronRight,
  Menu,
  X,
  ShieldCheck,
  Users,
  Settings,
  Trash2,
  Database as DatabaseIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { initializeApp, deleteApp } from 'firebase/app';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
  signOut,
  updateProfile,
  getAuth,
  sendPasswordResetEmail
} from 'firebase/auth';
import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  query, 
  where, 
  limit,
  orderBy, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  getDocFromServer,
  serverTimestamp,
  Timestamp,
  arrayUnion
} from 'firebase/firestore';
import { auth, db, app as firebaseApp } from './firebase';
import firebaseConfigJson from '../firebase-applet-config.json';

// --- Types ---
type UserRole = 'student' | 'admin';

interface User {
  id: string;
  name: string;
  email: string;
  matric_number?: string;
  role: UserRole;
}

interface Complaint {
  id: string;
  student_id: string;
  student_name?: string;
  title: string;
  description: string;
  room_number?: string;
  image_data?: string;
  resolved_image_data?: string;
  status: 'Pending' | 'In Progress' | 'Completed';
  created_at: any;
}

interface Stats {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
}

// --- Error Handling ---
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
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Components ---

const StatusBadge = ({ status }: { status: Complaint['status'] }) => {
  const colors = {
    'Pending': 'bg-amber-100 text-amber-700 border-amber-200',
    'In Progress': 'bg-blue-100 text-blue-700 border-blue-200',
    'Completed': 'bg-emerald-100 text-emerald-700 border-emerald-200'
  };

  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${colors[status]}`}>
      {status}
    </span>
  );
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [view, setView] = useState<'dashboard' | 'submit' | 'my-complaints' | 'admin-panel' | 'database' | 'users' | 'settings'>('dashboard');
  const [stats, setStats] = useState<Stats>({ total: 0, pending: 0, inProgress: 0, completed: 0 });
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [rawData, setRawData] = useState<{ users: any[], complaints: any[] }>({ users: [], complaints: [] });
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [emailDomain, setEmailDomain] = useState('');
  const [hostelConfig, setHostelConfig] = useState<{ blocks: { name: string, rooms: number }[] }>({ blocks: [] });
  const [roomsList, setRoomsList] = useState<string[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
  // Login Form State
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<'testing' | 'connected' | 'error'>('testing');
  const [isRegistering, setIsRegistering] = useState(false);
  const [regStep, setRegStep] = useState(1); // 1: Email, 2: OTP, 3: Details
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [isAdminReg, setIsAdminReg] = useState(false);

  // Registration Form State
  const [regEmail, setRegEmail] = useState('');
  const [regMatric, setRegMatric] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regName, setRegName] = useState('');

  // Complaint Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newImage, setNewImage] = useState<string | null>(null);
  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(null);

  useEffect(() => {
    // Validate Connection to Firestore
    const testConnection = async () => {
      try {
        // Just try to get current auth state (already reached firebase auth server)
        // and check if we can reach firestore by checking settings (publicly readable)
        const settingsRef = doc(db, 'settings', 'email_domain');
        await getDoc(settingsRef); 
        setFirebaseStatus('connected');
      } catch (error: any) {
        console.error("Firebase connection check error:", error);
        // We only treat it as a hard error if it's a network issue
        if (error.code === 'failed-precondition' || error.message?.includes('network')) {
          setFirebaseStatus('error');
          setFirebaseError(error.message);
        } else {
          // If we got a response (even if denied or not found), we are connected
          setFirebaseStatus('connected');
        }
      }
    };
    testConnection();

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const userDoc = await getDoc(doc(db, 'users', firebaseUser.uid));
          if (userDoc.exists()) {
            const userData = userDoc.data() as User;
            setUser({ id: firebaseUser.uid, ...userData });

            // Bootstrap central admin list if primary admin logs in
            if (userData.role === 'admin') {
              try {
                await setDoc(doc(db, 'settings', 'admins'), {
                  uids: arrayUnion(firebaseUser.uid)
                }, { merge: true });
              } catch (e) {
                console.warn("Could not auto-add to admin list (might be rules restriction):", e);
              }
            }
          } else {
            // User exists in Auth but not yet in Firestore. 
            // We don't sign out here because they might be in the middle of registering.
            setUser(null);
          }
        } catch (error) {
          console.error("Error fetching user data:", error);
          setUser(null);
        }
      } else {
        setUser(null);
      }
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    // Load Settings (Publicly readable) - Always active
    const unsubscribeSettings = onSnapshot(collection(db, 'settings'), (snapshot) => {
      snapshot.docs.forEach(doc => {
        if (doc.id === 'email_domain') setEmailDomain(doc.data().value);
        if (doc.id === 'hostel_config') {
          const config = doc.data().config || { blocks: [] };
          setHostelConfig(config);
          
          // Generate flat rooms list for student selection
          const flatRooms: string[] = [];
          config.blocks.forEach((block: any) => {
            for (let i = 1; i <= block.rooms; i++) {
              flatRooms.push(`${block.name} - Room ${i}`);
            }
          });
          setRoomsList(flatRooms);
        }
      });
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'settings');
    });

    if (!user || !isAuthReady) {
      return () => unsubscribeSettings();
    }

    // Real-time complaints listener
    let complaintsQuery;
    if (user.role === 'admin') {
      complaintsQuery = collection(db, 'complaints');
    } else {
      complaintsQuery = query(
        collection(db, 'complaints'), 
        where('student_id', '==', user.id)
      );
    }

    const unsubscribeComplaints = onSnapshot(complaintsQuery, (snapshot) => {
      const complaintsData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        created_at: doc.data().created_at?.toDate()?.toISOString() || new Date().toISOString()
      })) as Complaint[];
      setComplaints(complaintsData);
      
      if (user?.role === 'admin') {
        setRawData(prev => ({ ...prev, complaints: complaintsData }));
      }

      // Calculate stats locally from real-time data
      const newStats = complaintsData.reduce((acc, curr) => {
        acc.total++;
        if (curr.status === 'Pending') acc.pending++;
        else if (curr.status === 'In Progress') acc.inProgress++;
        else if (curr.status === 'Completed' || curr.status === 'Resolved') acc.completed++;
        return acc;
      }, { total: 0, pending: 0, inProgress: 0, completed: 0 });
      setStats(newStats);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'complaints');
    });

    // Admin-only listeners
    let unsubscribeUsers: () => void = () => {};

    if (user.role === 'admin') {
      unsubscribeUsers = onSnapshot(collection(db, 'users'), (snapshot) => {
        const usersData = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })) as User[];
        setAllUsers(usersData);
        setRawData(prev => ({ ...prev, users: usersData }));
      }, (error) => {
        handleFirestoreError(error, OperationType.LIST, 'users');
      });
    }

    return () => {
      unsubscribeComplaints();
      unsubscribeUsers();
      unsubscribeSettings();
    };
  }, [user, isAuthReady]);

  const updateSetting = async (key: string, value: string) => {
    try {
      await setDoc(doc(db, 'settings', key), { key, value });
      alert('Setting updated successfully');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `settings/${key}`);
    }
  };

  const resetSystemData = async () => {
    if (!window.confirm('🚨 DANGER: This will delete ALL complaints and student accounts from the DATABASE. \n\nIMPORTANT: This DOES NOT delete user credentials from the Secure Authentication System. Users will still exist in Firebase Auth but their profiles will be gone. Proceed?')) return;
    
    try {
      // For each collection, we delete docs one by one (demo approach)
      const complaintsSnap = await getDocs(collection(db, 'complaints'));
      for (const d of complaintsSnap.docs) {
        await deleteDoc(doc(db, 'complaints', d.id));
      }
      
      const usersSnap = await getDocs(collection(db, 'users'));
      for (const d of usersSnap.docs) {
        if (d.data().role !== 'admin') {
          await deleteDoc(doc(db, 'users', d.id));
        }
      }
      
      alert('✅ System data successfully reset. All student profiles and complaints have been cleared.');
    } catch (error) {
      alert('❌ Failed to reset system data. Check your permissions.');
      console.error("Reset error:", error);
    }
  };

  const deleteUser = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this user? \n\n⚠️ IMPORTANT: This only removes their Profile Data. Their login account remains active in the Secure Authentication System. To fully remove an account, you must delete it from the Firebase Console.')) {
      try {
        await deleteDoc(doc(db, 'users', id));
        alert('✅ User Profile deleted successfully. Note: The login credentials still exist in the Authentication system.');
      } catch (error) {
        console.error("Delete user error:", error);
        alert('❌ Failed to delete user. You may not have permission to delete this account.');
        handleFirestoreError(error, OperationType.DELETE, `users/${id}`);
      }
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const trimmedLoginId = loginId.trim();
    const trimmedPassword = password.trim();

    if (!trimmedLoginId || !trimmedPassword) {
      setLoginError('Please enter both email/matric number and password.');
      return;
    }

    try {
      // Firebase Auth requires email. If user provides matric number, we need to find their email first.
      let email = trimmedLoginId;
      if (!trimmedLoginId.includes('@')) {
        const q = query(collection(db, 'users'), where('matric_number', '==', trimmedLoginId), limit(1));
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) {
          setLoginError('No account found with this matric number or email. If you are an admin, please register with your designated email first.');
          return;
        }
        email = querySnapshot.docs[0].data().email;
      }

      await signInWithEmailAndPassword(auth, email, trimmedPassword);
      setView('dashboard');
    } catch (err: any) {
      console.error("Login error detail:", err);
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        setLoginError('Access Denied: Invalid credentials. Check your email/ID and password. If you haven\'t registered, please do so first.');
      } else if (err.code === 'auth/wrong-password') {
        setLoginError('Correct ID, but incorrect password. Please try again.');
      } else if (err.code === 'auth/network-request-failed') {
        setLoginError('Network error. This usually means the connection to Firebase is blocked or the domain is not authorized in Firebase Console.');
      } else if (err.code === 'auth/operation-not-allowed') {
        setLoginError('Email/Password login is not enabled in your Firebase Project. Please enable it in the Firebase Console (Authentication > Sign-in method).');
      } else {
        setLoginError(err.message || 'Invalid email/matric number or password');
      }
    }
  };

  const handleForgotPassword = async () => {
    const trimmedLoginId = loginId.trim();
    if (!trimmedLoginId) {
      setLoginError('Please enter your Registered Email or Matric Number first.');
      return;
    }

    let email = trimmedLoginId;

    try {
      // If it doesn't look like an email, assume it's a matric number and look up the email
      if (!trimmedLoginId.includes('@')) {
        const q = query(collection(db, 'users'), where('matric_number', '==', trimmedLoginId), limit(1));
        const querySnapshot = await getDocs(q);
        if (querySnapshot.empty) {
          setLoginError('No account found with this matric number. Please ensure you entered it correctly or use your email.');
          return;
        }
        email = querySnapshot.docs[0].data().email;
      }

      await sendPasswordResetEmail(auth, email);
      alert(`A password reset link has been sent to the email associated with your account (${email}). Please check your inbox.`);
      setLoginError('');
    } catch (err: any) {
      console.error("Password reset error:", err);
      if (err.code === 'auth/user-not-found') {
        setLoginError('Account not found. Please ensure you entered the correct email or matric number.');
      } else {
        setLoginError(err.message || 'Failed to send reset email.');
      }
    }
  };

  const handleSendOtp = async () => {
    setLoginError('');
    const trimmedEmail = regEmail.trim();
    if (!trimmedEmail) {
      setLoginError('Please enter your email first.');
      return;
    }

    if (!isAdminReg && emailDomain && !trimmedEmail.endsWith(emailDomain)) {
      setLoginError(`Please use your university email ending in ${emailDomain}`);
      return;
    }

    try {
      // Proactively check if email already exists in Firestore users collection
      const q = query(collection(db, 'users'), where('email', '==', trimmedEmail), limit(1));
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        setLoginError('An account already exists with this email address. Please login instead or use a different email.');
        return;
      }
    } catch (e) {
      console.warn("Pre-registration check skipped:", e);
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    setGeneratedOtp(otp);
    setRegStep(2);
    setLoginError('');
    // In a real app, we would send this via a backend service.
    console.log(`[DEMO ONLY] OTP for ${trimmedEmail}: ${otp}`);
    alert(`[DEMO ONLY] An OTP has been sent to ${trimmedEmail}. For this demonstration, the code is: ${otp}`);
  };

  const handleVerifyOtp = () => {
    if (otpInput === generatedOtp) {
      setRegStep(3);
      setLoginError('');
    } else {
      setLoginError('Invalid OTP. Please try again.');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    
    const trimmedName = regName.trim();
    const trimmedEmail = regEmail.trim();
    const trimmedMatric = regMatric.trim();
    const trimmedPassword = regPassword.trim();

    if (!trimmedName || !trimmedEmail || !trimmedPassword) {
      setLoginError('Please fill in all required fields.');
      return;
    }

    try {
      if (!isAdminReg && !trimmedMatric) {
        setLoginError('Matric number is required.');
        return;
      }

      const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
      const firebaseUser = userCredential.user;

      await updateProfile(firebaseUser, { displayName: trimmedName });

      const userData = {
        name: trimmedName,
        email: trimmedEmail,
        matric_number: isAdminReg ? 'ADMIN' : trimmedMatric,
        role: (isAdminReg ? 'admin' : 'student') as UserRole
      };

      await setDoc(doc(db, 'users', firebaseUser.uid), userData);
      
      setUser({ id: firebaseUser.uid, ...userData });
      setView('dashboard');
    } catch (err: any) {
      console.error("Registration error:", err);
      if (err.code === 'auth/network-request-failed') {
        setLoginError('Network error. Please check your internet connection.');
      } else if (err.code === 'auth/operation-not-allowed') {
        setLoginError('Email/Password registration is not enabled in your Firebase Project. Please enable it in the Firebase Console (Authentication > Sign-in method).');
      } else if (err.code === 'auth/email-already-in-use') {
        setLoginError('This account already exists in the Secure Authentication System. This can happen if the database was cleared but the authentication account remained. Please log in instead, or delete the account manually from the Firebase Console (Authentication tab).');
      } else {
        setLoginError(err.message || 'Registration failed');
      }
    }
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
      if (!allowedTypes.includes(file.type)) {
        alert('❌ Invalid file type. Only JPG, JPEG, and PNG are allowed.');
        e.target.value = '';
        return;
      }

      // Safe limit for Firestore document size constraints (base64 increases size by ~33%)
      // 700KB * 1.33 = ~930KB, which is safe within the 1MB document limit.
      if (file.size > 700 * 1024) { 
        alert('⚠️ Image is too large. Please select an image smaller than 700KB to ensure successful submission.');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewImage(reader.result as string);
      };
      reader.onerror = () => {
        alert('❌ Error reading file. Please try again.');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (!newRoomNumber) {
      alert('Please select your room number.');
      return;
    }
    
    try {
      const docData = {
        student_id: user.id,
        student_name: user.name,
        title: newTitle.trim(),
        description: newDesc.trim(),
        room_number: newRoomNumber,
        image_data: newImage || null,
        status: 'Pending',
        created_at: serverTimestamp()
      };

      await addDoc(collection(db, 'complaints'), docData);
      
      setNewTitle('');
      setNewDesc('');
      setNewRoomNumber('');
      setNewImage(null);
      alert('Complaint submitted successfully!');
      setView('my-complaints');
    } catch (err: any) {
      console.error("Error submitting complaint:", err);
      handleFirestoreError(err, OperationType.CREATE, 'complaints');
    }
  };

  const updateStatus = async (id: string, status: Complaint['status']) => {
    if (status === 'Completed') {
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/jpeg,image/jpg,image/png';
      fileInput.onchange = async (e: any) => {
        const file = e.target.files[0];
        if (file) {
          const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
          if (!allowedTypes.includes(file.type)) {
            alert('Invalid file type. Only JPG, JPEG, and PNG are allowed.');
            return;
          }
          if (file.size > 700 * 1024) {
            alert('Resolution proof image must be smaller than 700KB to ensure successful submission.');
            return;
          }
          const reader = new FileReader();
          reader.onloadend = async () => {
            try {
              await updateDoc(doc(db, 'complaints', id), { 
                status, 
                resolved_image_data: reader.result as string 
              });
              alert('Complaint completed successfully with proof of work.');
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, `complaints/${id}`);
            }
          };
          reader.readAsDataURL(file);
        } else {
          alert('Resolution image is mandatory to complete this complaint.');
        }
      };
      fileInput.click();
    } else {
      try {
        await updateDoc(doc(db, 'complaints', id), { status });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `complaints/${id}`);
      }
    }
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-900"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden"
        >
          <div className="bg-blue-900 p-8 text-white text-center">
            <h1 className="text-2xl font-display font-bold">Hostel Portal</h1>
            <p className="text-blue-200 text-sm mt-1">Complaint Management System</p>
          </div>
          
          <div className="flex border-b border-slate-100">
            <button 
              onClick={() => { setIsRegistering(false); setLoginError(''); setRegStep(1); setIsAdminReg(false); }}
              className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all ${!isRegistering ? 'text-blue-900 border-b-2 border-blue-900 bg-blue-50/50' : 'text-slate-400 hover:text-slate-600'}`}
            >
              Login
            </button>
            <button 
              onClick={() => { setIsRegistering(true); setLoginError(''); setRegStep(1); setIsAdminReg(false); }}
              className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all ${isRegistering ? 'text-blue-900 border-b-2 border-blue-900 bg-blue-50/50' : 'text-slate-400 hover:text-slate-600'}`}
            >
              Register
            </button>
          </div>

          {firebaseStatus === 'error' && (
            <div className="bg-amber-50 text-amber-700 px-8 py-3 text-xs border-b border-amber-100 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle size={14} /> 
                  <span className="font-bold">Firebase connection issue detected.</span>
                </div>
                <button 
                  onClick={() => window.location.reload()}
                  className="bg-amber-100 px-2 py-1 rounded text-[10px] font-bold uppercase hover:bg-amber-200"
                >
                  Retry Connection
                </button>
              </div>
              <p className="ml-6 text-slate-500">Error Description: {firebaseError || 'The client might be offline or blocked by a browser extension.'}</p>
              <p className="ml-6 text-slate-400">If you are an admin, ensure your browser is not blocking Firebase domains. If the issue persists, the app might need a few more seconds to fully deploy on the provider's side.</p>
            </div>
          )}

          {isRegistering ? (
            <div className="p-8 space-y-4">
              {loginError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle size={16} /> {loginError}
                </div>
              )}

              {/* Step 1: Registration Header */}
              {regStep === 1 && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-tight">University Email</label>
                    <input 
                      type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                      placeholder="john@student.edu"
                    />
                  </div>

                  <button 
                    onClick={handleSendOtp}
                    className="w-full bg-blue-900 hover:bg-blue-800 text-white font-semibold py-3 rounded-lg transition-colors shadow-lg shadow-blue-900/20 mt-4"
                  >
                    Send Verification OTP
                  </button>
                </div>
              )}

              {/* Step 2: OTP Verification */}
              {regStep === 2 && (
                <div className="space-y-4">
                  <div className="text-center space-y-2">
                    <p className="text-sm text-slate-600">Verification code sent to <span className="font-bold">{regEmail}</span></p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-tight text-center block">Enter 6-Digit OTP</label>
                    <input 
                      type="text" required value={otpInput} onChange={(e) => setOtpInput(e.target.value)}
                      maxLength={6}
                      className="w-full px-4 py-3 text-center text-2xl tracking-[1em] font-mono rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                      placeholder="000000"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setRegStep(1)}
                      className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 rounded-lg transition-colors"
                    >
                      Back
                    </button>
                    <button 
                      onClick={handleVerifyOtp}
                      className="flex-[2] bg-blue-900 hover:bg-blue-800 text-white font-semibold py-3 rounded-lg transition-colors shadow-lg shadow-blue-900/20"
                    >
                      Verify OTP
                    </button>
                  </div>
                </div>
              )}

              {/* Step 3: Account Details */}
              {regStep === 3 && (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-tight">Full Name</label>
                    <input 
                      type="text" required value={regName} onChange={(e) => setRegName(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                      placeholder="John Doe"
                    />
                  </div>
                  {!isAdminReg && (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-tight">Matric Number</label>
                        <input 
                          type="text" required value={regMatric} onChange={(e) => setRegMatric(e.target.value)}
                          className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                          placeholder="e.g. 2020/0092"
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-500 uppercase tracking-tight">Create Password</label>
                    <input 
                      type="password" required value={regPassword} onChange={(e) => setRegPassword(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                      placeholder="••••••••"
                    />
                  </div>
                  <button 
                    type="submit"
                    className="w-full bg-blue-900 hover:bg-blue-800 text-white font-semibold py-3 rounded-lg transition-colors shadow-lg shadow-blue-900/20 mt-4"
                  >
                    Complete Registration
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleLogin} className="p-8 space-y-6">
              {loginError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm flex items-center gap-2">
                  <AlertCircle size={16} /> {loginError}
                </div>
              )}
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Email or Matric Number</label>
                <input 
                  type="text" 
                  required
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                  placeholder="e.g. name@student.edu or 2021/4432"
                />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-sm font-medium text-slate-700">Password</label>
                  <button 
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 transition-colors"
                  >
                    Forgot Password?
                  </button>
                </div>
                <input 
                  type="password" 
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all"
                  placeholder="••••••••"
                />
              </div>
              <button 
                type="submit"
                className="w-full bg-blue-900 hover:bg-blue-800 text-white font-semibold py-3 rounded-lg transition-colors shadow-lg shadow-blue-900/20"
              >
                Login to Dashboard
              </button>
            </form>
          )}
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside className={`bg-blue-900 text-white transition-all duration-300 ${isSidebarOpen ? 'w-64' : 'w-20'} flex flex-col`}>
        <div className="p-6 flex items-center gap-3">
          <div className="bg-white/10 p-2 rounded-lg">
            <ShieldCheck className="text-blue-300" />
          </div>
          {isSidebarOpen && <span className="font-display font-bold text-lg">UniHostel</span>}
        </div>

        <nav className="flex-1 px-4 py-6 space-y-2">
          <SidebarItem 
            icon={<LayoutDashboard size={20} />} 
            label="Dashboard" 
            active={view === 'dashboard'} 
            collapsed={!isSidebarOpen}
            onClick={() => setView('dashboard')}
          />
          {user.role === 'student' && (
            <>
              <SidebarItem 
                icon={<PlusCircle size={20} />} 
                label="Submit Complaint" 
                active={view === 'submit'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('submit')}
              />
              <SidebarItem 
                icon={<ListTodo size={20} />} 
                label="My Complaints" 
                active={view === 'my-complaints'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('my-complaints')}
              />
            </>
          )}
          {user.role === 'admin' && (
            <>
              <SidebarItem 
                icon={<ShieldCheck size={20} />} 
                label="Admin Panel" 
                active={view === 'admin-panel'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('admin-panel')}
              />
              <SidebarItem 
                icon={<Users size={20} />} 
                label="User Management" 
                active={view === 'users'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('users')}
              />
              <SidebarItem 
                icon={<Settings size={20} />} 
                label="System Settings" 
                active={view === 'settings'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('settings')}
              />
              <SidebarItem 
                icon={<DatabaseIcon size={20} />} 
                label="Database" 
                active={view === 'database'} 
                collapsed={!isSidebarOpen}
                onClick={() => setView('database')}
              />
            </>
          )}
        </nav>

        <div className="p-4 border-t border-white/10">
          <button 
            onClick={() => signOut(auth)}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-red-500/10 hover:text-red-400 transition-colors"
          >
            <LogOut size={20} />
            {isSidebarOpen && <span className="font-medium">Logout</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <header className="bg-white border-b border-slate-200 h-16 flex items-center justify-between px-8">
          <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="text-slate-500 hover:text-blue-600 transition-colors">
            {isSidebarOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          
          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-semibold text-slate-900">{user.name}</p>
              <p className="text-xs text-slate-500 uppercase tracking-wider font-medium">{user.role}</p>
            </div>
            <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 border border-blue-200">
              <UserIcon size={20} />
            </div>
          </div>
        </header>

        {/* View Content */}
        <div className="flex-1 overflow-y-auto p-8">
          <AnimatePresence mode="wait">
            {view === 'dashboard' && (
              <motion.div 
                key="dashboard"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-8"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-display font-bold text-slate-800">Welcome Back, {user.name.split(' ')[0]}</h2>
                  <p className="text-slate-500 text-sm">{new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                </div>

                {/* Stats Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                  <StatCard label="Total Complaints" value={stats.total} icon={<ListTodo className="text-blue-600" />} color="blue" />
                  <StatCard label="Pending" value={stats.pending} icon={<Clock className="text-amber-600" />} color="amber" />
                  <StatCard label="In Progress" value={stats.inProgress} icon={<AlertCircle className="text-indigo-600" />} color="indigo" />
                  <StatCard label="Completed" value={stats.completed} icon={<CheckCircle2 className="text-emerald-600" />} color="emerald" />
                </div>

                {/* Recent Complaints */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="font-bold text-slate-800">Recent Complaints</h3>
                    <button onClick={() => setView(user.role === 'admin' ? 'admin-panel' : 'my-complaints')} className="text-blue-600 text-sm font-medium hover:underline">View All</button>
                  </div>
                  <div className="divide-y divide-slate-50">
                    {complaints.length > 0 ? (
                      complaints.slice(0, 5).map((c) => (
                        <div key={c.id} className="p-6 flex items-center justify-between hover:bg-slate-50 transition-colors">
                          <div className="space-y-1">
                            <p className="font-semibold text-slate-900">{c.title}</p>
                            <p className="text-xs text-slate-500">
                              {new Date(c.created_at).toLocaleDateString()} • {user.role === 'admin' ? c.student_name : 'You'} • {c.room_number || 'No Room'}
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            {c.image_data && <div className="w-8 h-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] text-slate-400 font-bold">IMG</div>}
                            <StatusBadge status={c.status} />
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-12 text-center text-slate-400 font-medium">No complaints found.</div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'submit' && (
              <motion.div 
                key="submit"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-2xl mx-auto space-y-6"
              >
                <div className="text-center space-y-2">
                  <h2 className="text-3xl font-display font-bold text-slate-800">Submit a Complaint</h2>
                  <p className="text-slate-500">Please provide detailed information about the issue.</p>
                </div>
                <form onSubmit={handleSubmitComplaint} className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-700">Complaint Title</label>
                      <input 
                        required
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                        placeholder="e.g. Broken Fan"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-medium text-slate-700">Room Number</label>
                      <select 
                        required
                        value={newRoomNumber}
                        onChange={(e) => setNewRoomNumber(e.target.value)}
                        className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                      >
                        <option value="">Select Room</option>
                        {roomsList.length > 0 ? (
                          roomsList.map(room => (
                            <option key={room} value={room}>{room}</option>
                          ))
                        ) : (
                          <option disabled>No rooms configured by admin</option>
                        )}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700">Description</label>
                    <textarea 
                      required
                      rows={5}
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none resize-none"
                      placeholder="Describe the issue in detail..."
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700">Upload Image (Optional - JPG, PNG only)</label>
                    <input 
                      type="file"
                      accept=".jpg,.jpeg,.png"
                      onChange={handleImageChange}
                      className="w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                    />
                    {newImage && (
                      <img src={newImage} alt="Preview" className="mt-2 h-32 rounded-lg object-cover border border-slate-200" />
                    )}
                  </div>
                  <button type="submit" className="w-full bg-blue-900 text-white py-3 rounded-lg font-bold hover:bg-blue-800 transition-colors">
                    Submit Complaint
                  </button>
                </form>
              </motion.div>
            )}

            {view === 'my-complaints' && (
              <motion.div 
                key="my-complaints"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <h2 className="text-2xl font-display font-bold text-slate-800">My Complaints</h2>
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-100">
                      <tr>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Title</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Date</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Status</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {complaints.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              {(c as any).image_data && (
                                <img src={(c as any).image_data} alt="Issue" className="h-10 w-10 rounded object-cover border border-slate-200" />
                              )}
                              <span className="font-medium text-slate-900">{c.title}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-sm text-slate-500">{new Date(c.created_at).toLocaleDateString()}</td>
                          <td className="px-6 py-4"><StatusBadge status={c.status} /></td>
                          <td className="px-6 py-4">
                            <button 
                              onClick={() => setSelectedComplaint(c)}
                              className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {view === 'admin-panel' && (
              <motion.div 
                key="admin-panel"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-6"
              >
                <h2 className="text-2xl font-display font-bold text-slate-800">Complaint Management</h2>
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-100">
                      <tr>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Student</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Complaint</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Status</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Update Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {complaints.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4">
                            <p className="font-medium text-slate-900">{c.student_name}</p>
                            <p className="text-xs text-slate-500">{new Date(c.created_at).toLocaleDateString()}</p>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              {(c as any).image_data && (
                                <img src={(c as any).image_data} alt="Issue" className="h-10 w-10 rounded object-cover border border-slate-200" />
                              )}
                              <div>
                                <p className="font-medium text-slate-900">{c.title}</p>
                                <button 
                                  onClick={() => setSelectedComplaint(c)}
                                  className="text-xs text-blue-600 hover:underline"
                                >
                                  View Full Details
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4"><StatusBadge status={c.status} /></td>
                          <td className="px-6 py-4">
                            <select 
                              value={c.status}
                              onChange={(e) => updateStatus(c.id, e.target.value as any)}
                              className="text-sm border border-slate-200 rounded-lg px-2 py-1 outline-none focus:ring-2 focus:ring-blue-500"
                            >
                              <option value="Pending">Pending</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Completed">Completed</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}
            {view === 'users' && (
              <motion.div 
                key="users"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-8"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-display font-bold text-slate-800">User Management</h2>
                </div>

                <div className="bg-blue-50 border border-blue-100 p-4 rounded-xl flex gap-3 text-sm text-blue-800">
                  <AlertCircle className="shrink-0" size={18} />
                  <div>
                    <p className="font-bold">Understanding Data Separation</p>
                    <p className="mt-1 opacity-90">Deleting a user here removes their <b>Profile Data</b> from Firestore, but their <b>Login Account</b> still exists in the Secure Authentication system. If a user was deleted but can't re-register, you must delete them manually from the Firebase Console.</p>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-100">
                      <tr>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Name</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Email</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Matric Number</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">Role</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {allUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4 font-semibold text-slate-900">{u.name}</td>
                          <td className="px-6 py-4 text-slate-600">{u.email}</td>
                          <td className="px-6 py-4 text-slate-600 font-mono text-sm">{u.matric_number || '-'}</td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${u.role === 'admin' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                              {u.role}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right">
                            {u.id !== user?.id && (
                              <button 
                                onClick={() => deleteUser(u.id)}
                                className="text-red-400 hover:text-red-600 transition-colors"
                              >
                                <Trash2 size={18} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            )}

            {view === 'settings' && (
              <motion.div 
                key="settings"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="max-w-2xl space-y-8"
              >
                <h2 className="text-2xl font-display font-bold text-slate-800">System Settings</h2>
                
                <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                  <div className="space-y-4">
                    <label className="text-sm font-bold text-slate-700 uppercase tracking-tight">Hostel & Room Management</label>
                    <p className="text-xs text-slate-500">Configure hostel blocks and number of rooms per block. The student room list will be generated automatically.</p>
                    
                    <div className="flex gap-4 items-center bg-blue-50 p-4 rounded-xl border border-blue-100">
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-blue-900">Total Blocks</p>
                        <p className="text-xs text-blue-700">Set the number of blocks in the hostel.</p>
                      </div>
                      <input 
                        type="number"
                        min="0"
                        max="20"
                        value={hostelConfig.blocks.length}
                        onChange={async (e) => {
                          const count = parseInt(e.target.value) || 0;
                          let newBlocks = [...hostelConfig.blocks];
                          if (count > newBlocks.length) {
                            for (let i = newBlocks.length; i < count; i++) {
                              newBlocks.push({ name: `Block ${String.fromCharCode(65 + i)}`, rooms: 10 });
                            }
                          } else if (count < newBlocks.length) {
                            newBlocks = newBlocks.slice(0, count);
                          }
                          await setDoc(doc(db, 'settings', 'hostel_config'), { config: { blocks: newBlocks } });
                        }}
                        className="w-24 px-4 py-2 rounded-lg border border-blue-200 focus:ring-2 focus:ring-blue-500 outline-none font-bold text-blue-900"
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {hostelConfig.blocks.map((block, idx) => (
                        <div key={idx} className="p-4 bg-slate-50 rounded-xl border border-slate-100 space-y-3">
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Block {idx + 1}</span>
                          </div>
                          <div className="space-y-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Block Name</label>
                            <input 
                              type="text"
                              value={block.name}
                              onChange={async (e) => {
                                const newBlocks = [...hostelConfig.blocks];
                                newBlocks[idx].name = e.target.value;
                                await setDoc(doc(db, 'settings', 'hostel_config'), { config: { blocks: newBlocks } });
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[10px] font-bold text-slate-500 uppercase">Number of Rooms</label>
                            <input 
                              type="number"
                              min="1"
                              value={block.rooms}
                              onChange={async (e) => {
                                const newBlocks = [...hostelConfig.blocks];
                                newBlocks[idx].rooms = parseInt(e.target.value) || 1;
                                await setDoc(doc(db, 'settings', 'hostel_config'), { config: { blocks: newBlocks } });
                              }}
                              className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                  <div className="space-y-2">
                    <label className="text-sm font-bold text-slate-700 uppercase tracking-tight">University Email Restriction</label>
                    <p className="text-xs text-slate-500 mb-2">Restrict student registration to a specific email domain (e.g. @funaab.edu.ng). Leave empty to allow any domain.</p>
                    <div className="flex gap-2">
                      <input 
                        type="text"
                        value={emailDomain}
                        onChange={(e) => setEmailDomain(e.target.value)}
                        className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 font-mono text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                        placeholder="e.g. @funaab.edu.ng"
                      />
                      <button 
                        onClick={() => updateSetting('email_domain', emailDomain)}
                        className="bg-blue-900 text-white px-6 py-2.5 rounded-lg text-sm font-bold hover:bg-blue-800 transition-colors"
                      >
                        Save Domain
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                  <div className="space-y-4">
                    <h3 className="text-sm font-bold text-slate-700 uppercase tracking-tight">System Maintenance</h3>
                    <button 
                      onClick={resetSystemData}
                      className="text-xs font-bold text-red-500 hover:text-red-700 transition-colors uppercase tracking-widest flex items-center gap-2"
                    >
                      <Trash2 size={14} />
                      Reset System (Clear Students & Complaints)
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {view === 'database' && (
              <motion.div 
                key="database"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-8"
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-display font-bold text-slate-800">Database Explorer</h2>
                  <span className="text-xs text-slate-500">Live Connection: {firebaseStatus}</span>
                </div>

                <div className="bg-amber-50 border border-amber-100 p-4 rounded-xl flex gap-3 text-sm text-amber-800">
                  <DatabaseIcon className="shrink-0" size={18} />
                  <div>
                    <p className="font-bold">Database Mismatch Notice</p>
                    <p className="mt-1 opacity-90">If an account seems to "exist" during registration but isn't in the <b>users</b> table below, it means the <b>Firebase Authentication</b> record still exists. Use the Firebase Console to clear Authentication accounts when performing a full system reset.</p>
                  </div>
                </div>
                
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="font-bold text-slate-700">Table: users</h3>
                    <span className="text-xs font-medium text-slate-400">{rawData.users.length} Users</span>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2">ID</th>
                          <th className="px-4 py-2">Name</th>
                          <th className="px-4 py-2">Email</th>
                          <th className="px-4 py-2">Matric</th>
                          <th className="px-4 py-2">Role</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rawData.users.map(u => (
                          <tr key={u.id} className="border-b border-slate-50">
                            <td className="px-4 py-2 font-mono text-[10px]">{u.id}</td>
                            <td className="px-4 py-2 font-medium">{u.name}</td>
                            <td className="px-4 py-2">{u.email}</td>
                            <td className="px-4 py-2">{u.matric_number || '-'}</td>
                            <td className="px-4 py-2">{u.role}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="font-bold text-slate-700">Table: complaints</h3>
                    <span className="text-xs font-medium text-slate-400">{complaints.length} Complaints</span>
                  </div>
                  <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-100">
                        <tr>
                          <th className="px-4 py-2">ID</th>
                          <th className="px-4 py-2">Title</th>
                          <th className="px-4 py-2">Room</th>
                          <th className="px-4 py-2">Status</th>
                          <th className="px-4 py-2">Image</th>
                          <th className="px-4 py-2">Resolution</th>
                        </tr>
                      </thead>
                      <tbody>
                        {complaints.map(c => (
                          <tr key={c.id} className="border-b border-slate-50">
                            <td className="px-4 py-2 font-mono text-[10px]">{c.id}</td>
                            <td className="px-4 py-2 font-medium">{c.title}</td>
                            <td className="px-4 py-2 text-xs">{c.room_number || '-'}</td>
                            <td className="px-4 py-2">{c.status}</td>
                            <td className="px-4 py-2">
                              {c.image_data ? (
                                <span className="text-emerald-600 font-medium">Yes</span>
                              ) : (
                                <span className="text-slate-400">No</span>
                              )}
                            </td>
                            <td className="px-4 py-2">
                              {c.resolved_image_data ? (
                                <span className="text-emerald-600 font-medium">Yes</span>
                              ) : (
                                <span className="text-slate-400">No</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Details Modal */}
        <AnimatePresence>
          {selectedComplaint && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
              >
                <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-blue-900 text-white">
                  <h3 className="text-xl font-display font-bold">Complaint Details</h3>
                  <button onClick={() => setSelectedComplaint(null)} className="hover:bg-white/10 p-1 rounded-lg transition-colors">
                    <X size={24} />
                  </button>
                </div>
                <div className="p-8 space-y-6 max-h-[80vh] overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500 uppercase tracking-wider font-bold">Status</p>
                      <StatusBadge status={selectedComplaint.status} />
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-xs text-slate-500 uppercase tracking-wider font-bold">Room Number</p>
                      <p className="text-sm font-bold text-blue-900">{selectedComplaint.room_number || 'N/A'}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 uppercase tracking-wider font-bold">Title</p>
                    <p className="text-lg font-semibold text-slate-900">{selectedComplaint.title}</p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 uppercase tracking-wider font-bold">Description</p>
                    <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{selectedComplaint.description}</p>
                  </div>

                  {(selectedComplaint as any).image_data && (
                    <div className="space-y-2">
                      <p className="text-xs text-slate-500 uppercase tracking-wider font-bold">Issue Image</p>
                      <img 
                        src={(selectedComplaint as any).image_data} 
                        alt="Issue" 
                        className="w-full rounded-xl border border-slate-200 shadow-sm"
                      />
                    </div>
                  )}

                  {(selectedComplaint as any).resolved_image_data && (
                    <div className="space-y-2">
                      <p className="text-xs text-slate-500 uppercase tracking-wider font-bold text-emerald-600">Resolution Proof</p>
                      <img 
                        src={(selectedComplaint as any).resolved_image_data} 
                        alt="Resolution Proof" 
                        className="w-full rounded-xl border border-emerald-200 shadow-sm"
                      />
                    </div>
                  )}
                </div>
                <div className="p-6 bg-slate-50 border-t border-slate-100 text-right">
                  <button 
                    onClick={() => setSelectedComplaint(null)}
                    className="px-6 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg font-semibold transition-colors"
                  >
                    Close
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

// --- Subcomponents ---

function SidebarItem({ icon, label, active, onClick, collapsed }: { icon: React.ReactNode, label: string, active: boolean, onClick: () => void, collapsed: boolean }) {
  return (
    <button 
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${active ? 'bg-white text-blue-900 shadow-lg' : 'hover:bg-white/10 text-blue-100'}`}
    >
      {icon}
      {!collapsed && <span className="font-medium">{label}</span>}
      {active && !collapsed && <ChevronRight size={16} className="ml-auto opacity-50" />}
    </button>
  );
}

function StatCard({ label, value, icon, color }: { label: string, value: number, icon: React.ReactNode, color: string }) {
  const bgColors: Record<string, string> = {
    blue: 'bg-blue-50',
    amber: 'bg-amber-50',
    indigo: 'bg-indigo-50',
    emerald: 'bg-emerald-50'
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
      <div className={`h-12 w-12 rounded-xl ${bgColors[color]} flex items-center justify-center`}>
        {icon}
      </div>
      <div>
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <p className="text-2xl font-display font-bold text-slate-900">{value}</p>
      </div>
    </div>
  );
}
