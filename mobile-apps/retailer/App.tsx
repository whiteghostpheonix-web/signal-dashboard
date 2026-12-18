import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable,
  SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';

const API = process.env.EXPO_PUBLIC_API_BASE_URL || 'https://device-finance-api.whiteghostpheonix.workers.dev';
const TOKEN_KEY = 'signal_retailer_session';
const EMAIL_KEY = 'signal_retailer_email';
type AnyRecord = Record<string, any>;
type Tab = 'overview'|'applications'|'payments'|'commissions'|'catalog'|'notifications'|'profile';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner:true, shouldShowList:true, shouldPlaySound:true, shouldSetBadge:false
  })
});

async function api(path:string,token?:string,options:RequestInit={}) {
  const response=await fetch(API+path,{
    ...options,
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})}
  });
  const raw=await response.text();let body:any=null;
  try{body=raw?JSON.parse(raw):null;}catch{body={error:raw};}
  if(!response.ok){const error:any=new Error(body?.error||'Request failed ('+response.status+')');error.status=response.status;throw error;}
  return body;
}
function Button({title,onPress,secondary=false,disabled=false}:any){
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button,secondary&&styles.secondary,disabled&&styles.disabled]}><Text style={styles.buttonText}>{title}</Text></Pressable>;
}
function Stat({label,value}:any){return <View style={styles.stat}><Text style={styles.muted}>{label}</Text><Text style={styles.statValue}>{String(value??0)}</Text></View>;}
function Card({item}:any){
  const title=item.device_model||item.customer?.full_name||item.customer_name||item.plan_name||item.kind||item.email||item.id||'Record';
  const detail=[item.status,item.imei,item.message,item.created_at].filter(Boolean).join(' · ');
  return <View style={styles.record}><Text style={styles.recordTitle}>{String(title)}</Text>{detail?<Text style={styles.muted}>{detail}</Text>:null}</View>;
}
function money(v:any){return 'UGX '+new Intl.NumberFormat('en-UG').format(Number(v||0));}

export default function App(){
  const [token,setToken]=useState('');
  const [email,setEmail]=useState('');
  const [otp,setOtp]=useState('');
  const [otpSent,setOtpSent]=useState(false);
  const [authBusy,setAuthBusy]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [tab,setTab]=useState<Tab>('overview');
  const [profile,setProfile]=useState<AnyRecord|null>(null);
  const [applications,setApplications]=useState<AnyRecord[]>([]);
  const [catalog,setCatalog]=useState<AnyRecord[]>([]);
  const [payments,setPayments]=useState<AnyRecord>({summary:{},devices:[],payments:[]});
  const [commission,setCommission]=useState<AnyRecord>({withdrawals:[],earned_ugx:0,withdrawn_or_reserved_ugx:0,available_ugx:0});
  const [notifications,setNotifications]=useState<AnyRecord[]>([]);
  const [plans,setPlans]=useState<AnyRecord[]>([]);

  const load=useCallback(async(activeToken=token)=>{
    if(!activeToken)return;setBusy(true);setError('');
    try{
      const [apps,cat,notices,comm,pay,prof,planRows]=await Promise.all([
        api('/api/retailer/applications',activeToken),
        api('/api/retailer/catalog',activeToken),
        api('/api/retailer/notifications',activeToken),
        api('/api/retailer/withdrawals',activeToken),
        api('/api/retailer/payments',activeToken),
        api('/api/retailer/profile',activeToken),
        api('/api/retailer/plans',activeToken)
      ]);
      setApplications(Array.isArray(apps)?apps:[]);
      setCatalog(Array.isArray(cat?.devices)?cat.devices:[]);
      setNotifications(Array.isArray(notices)?notices:[]);
      setCommission(comm||{});
      setPayments(pay||{summary:{},devices:[],payments:[]});
      setProfile(prof?.profile||null);
      setPlans(Array.isArray(planRows)?planRows:[]);
    }catch(e:any){setError(e.message);if(e.status===401){await SecureStore.deleteItemAsync(TOKEN_KEY);setToken('');}}
    finally{setBusy(false);}
  },[token]);

  const registerPush=useCallback(async(activeToken:string)=>{
    if(Platform.OS!=='android')return;
    try{
      await Notifications.setNotificationChannelAsync('signal-retailer',{
        name:'Signal Retailer alerts',importance:Notifications.AndroidImportance.MAX,
        vibrationPattern:[0,250,150,250],lightColor:'#2563eb'
      });
      const permission=await Notifications.requestPermissionsAsync();
      if(permission.status!=='granted')return;
      const nativeToken=await Notifications.getDevicePushTokenAsync();
      if(nativeToken.type!=='fcm'||!nativeToken.data)throw new Error('Android did not return an FCM device token.');
      await api('/api/retailer/push-token',activeToken,{method:'POST',body:JSON.stringify({fcm_token:nativeToken.data})});
      setNotice('Push notifications are enabled on this device.');
    }catch(e:any){setNotice('Push setup is not ready: '+e.message);}
  },[]);

  useEffect(()=>{
    (async()=>{
      const saved=await SecureStore.getItemAsync(TOKEN_KEY);
      const savedEmail=await SecureStore.getItemAsync(EMAIL_KEY);
      if(!saved)return;
      try{
        const prof=await api('/api/retailer/profile',saved);
        setToken(saved);setEmail(savedEmail||prof?.profile?.email||'');
        await load(saved);await registerPush(saved);
      }catch{await SecureStore.deleteItemAsync(TOKEN_KEY);}
    })();
  },[]);

  async function requestOtp(){
    setAuthBusy(true);setError('');setNotice('');
    try{
      await api('/api/retailer/request-otp',undefined,{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase()})});
      setEmail(email.trim().toLowerCase());setOtpSent(true);setNotice('A six-digit code has been sent to the registered retailer email.');
    }catch(e:any){setError(e.message);}finally{setAuthBusy(false);}
  }
  async function verifyOtp(){
    setAuthBusy(true);setError('');
    try{
      const result=await api('/api/retailer/verify-otp',undefined,{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase(),code:otp.trim()})});
      await SecureStore.setItemAsync(TOKEN_KEY,result.token);await SecureStore.setItemAsync(EMAIL_KEY,result.email);
      setToken(result.token);setEmail(result.email);setOtp('');setOtpSent(false);
      await load(result.token);await registerPush(result.token);
    }catch(e:any){setError(e.message);}finally{setAuthBusy(false);}
  }
  async function logout(){
    try{if(token)await api('/api/retailer/logout',token,{method:'POST'});}catch{}
    await SecureStore.deleteItemAsync(TOKEN_KEY);await SecureStore.deleteItemAsync(EMAIL_KEY);
    setToken('');setProfile(null);setApplications([]);setOtpSent(false);setTab('overview');
  }

  const list=useMemo(()=>{
    if(tab==='applications')return applications;
    if(tab==='payments')return payments.payments||[];
    if(tab==='commissions')return commission.withdrawals||[];
    if(tab==='catalog')return catalog;
    if(tab==='notifications')return notifications;
    return [];
  },[tab,applications,payments,commission,catalog,notifications]);

  if(!token)return <SafeAreaView style={styles.safe}><KeyboardAvoidingView style={styles.auth} behavior={Platform.OS==='ios'?'padding':undefined}>
    <View style={styles.brand}><Text style={styles.brandMark}>S</Text><View><Text style={styles.eyebrow}>SIGNAL ELECTRONICS</Text><Text style={styles.heading}>Retailer mobile</Text></View></View>
    <Text style={styles.muted}>Sign in with the same registered retailer email and one-time code used by the existing Retailer portal.</Text>
    {error?<Text style={styles.error}>{error}</Text>:null}{notice?<Text style={styles.notice}>{notice}</Text>:null}
    <Text style={styles.label}>Registered retailer email</Text>
    <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com" placeholderTextColor="#718096" style={styles.input}/>
    {otpSent?<><Text style={styles.label}>Six-digit code</Text><TextInput value={otp} onChangeText={v=>setOtp(v.replace(/\D/g,'').slice(0,6))} keyboardType="number-pad" maxLength={6} placeholder="000000" placeholderTextColor="#718096" style={styles.input}/></>:null}
    <Button title={authBusy?'Please wait…':otpSent?'Verify and sign in':'Send sign-in code'} disabled={authBusy||!email.trim()||(otpSent&&otp.length!==6)} onPress={otpSent?verifyOtp:requestOtp}/>
    {otpSent?<Button title="Change email" secondary onPress={()=>{setOtpSent(false);setOtp('');setError('');}}/>:null}
  </KeyboardAvoidingView></SafeAreaView>;

  const summary=payments.summary||{};
  const tabs:Tab[]=['overview','applications','payments','commissions','catalog','notifications','profile'];
  return <SafeAreaView style={styles.safe}>
    <View style={styles.top}><View><Text style={styles.eyebrow}>SIGNAL ELECTRONICS</Text><Text style={styles.heading}>Retailer workspace</Text><Text style={styles.muted}>{profile?.name||email}</Text></View><Button title="Sign out" secondary onPress={logout}/></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs}>{tabs.map(t=><Pressable key={t} onPress={()=>setTab(t)} style={[styles.tab,tab===t&&styles.tabActive]}><Text style={[styles.tabText,tab===t&&styles.tabTextActive]}>{t[0].toUpperCase()+t.slice(1)}</Text></Pressable>)}</ScrollView>
    {error?<Text style={styles.error}>{error}</Text>:null}{notice?<Text style={styles.notice}>{notice}</Text>:null}
    {busy?<ActivityIndicator color="#60a5fa" style={{margin:18}}/>:null}
    <View style={styles.content}>
      {tab==='overview'?<ScrollView><View style={styles.stats}><Stat label="Applications" value={applications.length}/><Stat label="Customer devices" value={(payments.devices||[]).length}/><Stat label="Collected (UGX)" value={summary.collected_ugx}/><Stat label="Available commission" value={money(commission.available_ugx)}/></View><Text style={styles.section}>Latest applications</Text>{applications.slice(0,8).map((item,i)=><Card key={item.id||i} item={item}/>)}</ScrollView>:null}
      {tab==='profile'?<ScrollView><View style={styles.record}><Text style={styles.recordTitle}>{profile?.name||'Retailer profile'}</Text><Text style={styles.muted}>{profile?.email||email}</Text><Text style={styles.muted}>{profile?.phone||''}</Text><Text style={styles.muted}>Organisation: {profile?.org_id||'Assigned by admin'}</Text><Text style={styles.muted}>KYC: {profile?.kyc_verified?'Verified':'Managed by Admin'}</Text></View><Button title="Refresh push registration" onPress={()=>registerPush(token)}/></ScrollView>:null}
      {tab!=='overview'&&tab!=='profile'?<FlatList data={list} keyExtractor={(item:any,i)=>String(item.id||item.imei||item.reference||i)} renderItem={({item}:any)=><Card item={item}/>} ListEmptyComponent={<Text style={styles.muted}>No records returned for this section.</Text>}/>:null}
      {tab==='payments'?<Text style={styles.muted}>Collected: {money(summary.collected_ugx)} · Pending: {money(summary.pending_ugx)} · Failed: {money(summary.failed_ugx)}</Text>:null}
      {tab==='commissions'?<Text style={styles.muted}>Earned: {money(commission.earned_ugx)} · Available: {money(commission.available_ugx)}</Text>:null}
      {tab==='notifications'?<Text style={styles.muted}>Push alerts are sent through the existing Firebase FCM integration when application, deposit, payment, and provisioning events occur.</Text>:null}
    </View>
    <View style={styles.bottom}><Button title="Refresh data" onPress={()=>load()} disabled={busy}/></View>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:'#060b14'},auth:{flex:1,justifyContent:'center',padding:24,gap:14},
  brand:{flexDirection:'row',alignItems:'center',gap:12,marginBottom:12},brandMark:{width:48,height:48,borderRadius:15,backgroundColor:'#2563eb',color:'#fff',textAlign:'center',textAlignVertical:'center',fontSize:26,fontWeight:'900',overflow:'hidden'},
  eyebrow:{color:'#60a5fa',fontSize:11,fontWeight:'800',letterSpacing:2},heading:{color:'#f8fafc',fontSize:22,fontWeight:'800'},muted:{color:'#94a3b8',fontSize:13,lineHeight:19},
  label:{color:'#cbd5e1',fontSize:13,fontWeight:'700'},input:{backgroundColor:'#111c2d',borderColor:'#26364d',borderWidth:1,borderRadius:12,padding:14,color:'#fff'},
  button:{backgroundColor:'#2563eb',paddingVertical:12,paddingHorizontal:15,borderRadius:12,alignItems:'center',marginVertical:4},secondary:{backgroundColor:'#172338',borderWidth:1,borderColor:'#334155'},disabled:{opacity:.5},buttonText:{color:'#fff',fontWeight:'800'},
  error:{color:'#fecaca',backgroundColor:'#451a1a',padding:10,borderRadius:9,margin:10},notice:{color:'#bfdbfe',backgroundColor:'#172554',padding:10,borderRadius:9,margin:10},
  top:{padding:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},tabs:{maxHeight:54,flexGrow:0,paddingHorizontal:10},tab:{padding:12,marginHorizontal:4,borderRadius:10,backgroundColor:'#111c2d'},tabActive:{backgroundColor:'#1d4ed8'},tabText:{color:'#cbd5e1',fontWeight:'700'},tabTextActive:{color:'#fff'},
  content:{flex:1,paddingHorizontal:14,paddingTop:8},stats:{flexDirection:'row',flexWrap:'wrap',gap:10},stat:{width:'48%',backgroundColor:'#111c2d',borderRadius:14,padding:14,marginBottom:4},statValue:{color:'#fff',fontSize:18,fontWeight:'900',marginTop:6},
  section:{color:'#f8fafc',fontWeight:'800',fontSize:17,marginVertical:14},record:{backgroundColor:'#111c2d',borderColor:'#26364d',borderWidth:1,borderRadius:12,padding:13,marginBottom:9},recordTitle:{color:'#f8fafc',fontWeight:'800',fontSize:14},
  bottom:{padding:12,borderTopWidth:1,borderTopColor:'#1e293b'}
});
