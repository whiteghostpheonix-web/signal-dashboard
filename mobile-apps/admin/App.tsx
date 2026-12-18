import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable,
  SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';

const API = 'https://device-finance-api.whiteghostpheonix.workers.dev';
const TOKEN_KEY = 'signal_admin_session';
const EMAIL_KEY = 'signal_admin_email';

type AnyRecord = Record<string, any>;
type Tab = 'overview' | 'devices' | 'plans' | 'retailers' | 'applications' | 'payments' | 'notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false
  })
});

async function api(path: string, token?: string, options: RequestInit = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(options.headers || {})
    }
  });
  const raw = await response.text();
  let body: any = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = { error: raw }; }
  if (!response.ok) {
    const error: any = new Error(body?.error || 'Request failed (' + response.status + ')');
    error.status = response.status;
    throw error;
  }
  return body;
}

function Button({ title, onPress, secondary = false, disabled = false }: any) {
  return <Pressable disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={styles.buttonText}>{title}</Text>
  </Pressable>;
}
function Stat({ label, value }: {label:string;value:any}) {
  return <View style={styles.stat}><Text style={styles.muted}>{label}</Text><Text style={styles.statValue}>{String(value ?? 0)}</Text></View>;
}
function RecordCard({ item, titleKey = 'name' }: {item:AnyRecord;titleKey?:string}) {
  const title = item[titleKey] || item.customer?.full_name || item.device?.imei || item.device_imei || item.device_model || item.model || item.customer_name || item.reference || item.email || item.id || 'Record';
  const detail = [item.workflow_status || item.status, item.device?.imei || item.device_imei || item.imei, item.phone, item.plan_name || item.device?.device_model, item.amount_ugx].filter(Boolean).join(' · ');
  return <View style={styles.record}><Text style={styles.recordTitle}>{String(title)}</Text>{detail ? <Text style={styles.muted}>{detail}</Text> : null}</View>;
}

export default function App() {
  const [token,setToken] = useState('');
  const [email,setEmail] = useState('');
  const [otp,setOtp] = useState('');
  const [otpSent,setOtpSent] = useState(false);
  const [admin,setAdmin] = useState<AnyRecord|null>(null);
  const [tab,setTab] = useState<Tab>('overview');
  const [data,setData] = useState<AnyRecord>({});
  const [busy,setBusy] = useState(false);
  const [authBusy,setAuthBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [selectedApplication,setSelectedApplication]=useState<AnyRecord|null>(null);
  const [idFrontPreview,setIdFrontPreview]=useState('');
  const [idBackPreview,setIdBackPreview]=useState('');
  const [reviewLoading,setReviewLoading]=useState(false);
  const [reviewReason,setReviewReason]=useState('Please contact the retailer to correct the submitted information and resubmit.');

  const load = useCallback(async (activeToken = token) => {
    if (!activeToken) return;
    setBusy(true); setError('');
    try {
      const [summary,devices,plans,retailers,applications,paymentData] = await Promise.all([
        api('/api/dashboard/summary',activeToken),
        api('/api/dashboard/devices',activeToken),
        api('/api/plans',activeToken),
        api('/api/resellers',activeToken),
        api('/api/admin/retailer/applications',activeToken).catch(()=>({applications:[]})),
        api('/api/admin/payments?limit=50',activeToken).catch(()=>({payments:[]}))
      ]);
      setData({
        summary,
        devices:Array.isArray(devices)?devices:[],
        plans:Array.isArray(plans)?plans:[],
        retailers:Array.isArray(retailers)?retailers:[],
        applications:applications?.applications||[],
        payments:Array.isArray(paymentData)?paymentData:(paymentData?.payments||[])
      });
    } catch(e:any) {
      setError(e.message);
      if(e.status===401){await SecureStore.deleteItemAsync(TOKEN_KEY);setToken('');setAdmin(null);}
    } finally { setBusy(false); }
  },[token]);

  const registerPush = useCallback(async (activeToken:string) => {
    if (Platform.OS !== 'android') return;
    try {
      await Notifications.setNotificationChannelAsync('signal-admin', {
        name:'Signal Admin alerts', importance:Notifications.AndroidImportance.MAX,
        vibrationPattern:[0,250,150,250], lightColor:'#2563eb'
      });
      const permission = await Notifications.requestPermissionsAsync();
      if (permission.status !== 'granted') return;
      const nativeToken = await Notifications.getDevicePushTokenAsync();
      if (!nativeToken.data) throw new Error('Android did not return an FCM device token.');
      await api('/api/admin/push-token',activeToken,{method:'POST',body:JSON.stringify({fcm_token:nativeToken.data})});
      setNotice('Push notifications are enabled on this device.');
    } catch(e:any) {
      setNotice('Push setup is not ready: ' + e.message);
    }
  },[]);

  useEffect(() => {
    (async()=>{
      const saved = await SecureStore.getItemAsync(TOKEN_KEY);
      const savedEmail = await SecureStore.getItemAsync(EMAIL_KEY);
      if(!saved) return;
      try {
        const result = await api('/api/admin/me',saved);
        setToken(saved); setEmail(savedEmail||result.admin?.email||''); setAdmin(result.admin||null);
        await load(saved); await registerPush(saved);
      } catch { await SecureStore.deleteItemAsync(TOKEN_KEY); }
    })();
  },[]);

  async function requestOtp() {
    setAuthBusy(true);setError('');setNotice('');
    try {
      await api('/api/admin/request-otp',undefined,{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase()})});
      setEmail(email.trim().toLowerCase());setOtpSent(true);setNotice('If this email is authorized, a six-digit code has been sent.');
    } catch(e:any){setError(e.message);} finally{setAuthBusy(false);}
  }
  async function verifyOtp() {
    setAuthBusy(true);setError('');
    try {
      const result=await api('/api/admin/verify-otp',undefined,{method:'POST',body:JSON.stringify({email:email.trim().toLowerCase(),otp:otp.trim()})});
      await SecureStore.setItemAsync(TOKEN_KEY,result.token);
      await SecureStore.setItemAsync(EMAIL_KEY,result.admin?.email||email.trim().toLowerCase());
      setToken(result.token);setAdmin(result.admin||null);setOtp('');setOtpSent(false);
      await load(result.token);await registerPush(result.token);
    } catch(e:any){setError(e.message);} finally{setAuthBusy(false);}
  }
  async function logout() {
    try { if(token) await api('/api/admin/logout',token,{method:'POST'}); } catch {}
    await SecureStore.deleteItemAsync(TOKEN_KEY);await SecureStore.deleteItemAsync(EMAIL_KEY);
    setToken('');setAdmin(null);setData({});setTab('overview');setOtpSent(false);
  }
  async function openApplicationReview(item:AnyRecord){
    setSelectedApplication(item);setIdFrontPreview('');setIdBackPreview('');setReviewLoading(true);setError('');
    const frontKey=item.customer?.media?.customer_nin_front;
    const backKey=item.customer?.media?.customer_nin_back;
    try{
      const [front,back]=await Promise.all([
        frontKey?api('/api/admin/retailer/media?application_id='+encodeURIComponent(String(item.id))+'&key='+encodeURIComponent(String(frontKey)),token):Promise.resolve(null),
        backKey?api('/api/admin/retailer/media?application_id='+encodeURIComponent(String(item.id))+'&key='+encodeURIComponent(String(backKey)),token):Promise.resolve(null)
      ]);
      setIdFrontPreview(front?.data_url||'');setIdBackPreview(back?.data_url||'');
    }catch(e:any){setError('Could not load the customer ID images: '+e.message);}
    finally{setReviewLoading(false);}
  }

  async function reviewApplication(id:string,decision:'approve'|'reject') {
    const reason='Please contact the retailer to correct the submitted information and resubmit.';
    Alert.alert(
      decision==='approve'?'Approve customer application?':'Reject customer application?',
      decision==='approve'
        ? 'Approval prepares the device and, when the selected plan requires a deposit, sends the customer a ROHOPay payment prompt. Continue only after checking the application and approved plan.'
        : 'This records a rejection and sends the reason to the retailer.',
      [
        {text:'Cancel',style:'cancel'},
        {text:decision==='approve'?'Approve and request deposit':'Reject application',style:decision==='reject'?'destructive':'default',onPress:async()=>{
          setBusy(true);setError('');setNotice('');
          try {
            await api('/api/admin/retailer/applications/'+encodeURIComponent(id)+'/decision',token,{
              method:'POST',body:JSON.stringify({decision,reason:decision==='reject'?reason:''})
            });
            setNotice(decision==='approve'?'Application approved. The backend has handled the approved deposit workflow.':'Application rejected.');
            setSelectedApplication(null);await load();
          } catch(e:any){setError(e.message);} finally{setBusy(false);}
        }}
      ]
    );
  }

  const summary = data.summary || {};
  const tabs:Tab[]=['overview','devices','plans','retailers','applications','payments','notifications'];
  const list = useMemo(()=>{
    if(tab==='devices')return data.devices||[];
    if(tab==='plans')return data.plans||[];
    if(tab==='retailers')return data.retailers||[];
    if(tab==='applications')return data.applications||[];
    if(tab==='payments')return data.payments||[];
    return [];
  },[tab,data]);

  if(!token) return <SafeAreaView style={styles.safe}><KeyboardAvoidingView behavior={Platform.OS==='ios'?'padding':undefined} style={styles.authWrap}>
    <View style={styles.brand}><Text style={styles.brandMark}>S</Text><View><Text style={styles.eyebrow}>SIGNAL ELECTRONICS</Text><Text style={styles.heading}>Admin mobile</Text></View></View>
    <Text style={styles.muted}>Secure sign-in uses the same registered Admin email and one-time code as the existing portal.</Text>
    {error?<Text style={styles.error}>{error}</Text>:null}{notice?<Text style={styles.notice}>{notice}</Text>:null}
    <Text style={styles.label}>Registered Admin email</Text>
    <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="admin@example.com" placeholderTextColor="#718096" style={styles.input}/>
    {otpSent?<><Text style={styles.label}>Six-digit code</Text><TextInput value={otp} onChangeText={v=>setOtp(v.replace(/\D/g,'').slice(0,6))} keyboardType="number-pad" maxLength={6} placeholder="000000" placeholderTextColor="#718096" style={styles.input}/></>:null}
    <Button title={authBusy?'Please wait…':otpSent?'Verify and sign in':'Send sign-in code'} disabled={authBusy||!email.trim()||(otpSent&&otp.length!==6)} onPress={otpSent?verifyOtp:requestOtp}/>
    {otpSent?<Button title="Change email" secondary onPress={()=>{setOtpSent(false);setOtp('');setError('');}}/>:null}
  </KeyboardAvoidingView></SafeAreaView>;

  return <SafeAreaView style={styles.safe}>
    <View style={styles.top}><View><Text style={styles.eyebrow}>SIGNAL ELECTRONICS</Text><Text style={styles.heading}>Admin workspace</Text><Text style={styles.muted}>{admin?.display_name||email} · {admin?.role||'Admin'}</Text></View><Button title="Sign out" secondary onPress={logout}/></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs}>{tabs.map(t=><Pressable key={t} onPress={()=>setTab(t)} style={[styles.tab,tab===t&&styles.tabActive]}><Text style={[styles.tabText,tab===t&&styles.tabTextActive]}>{t[0].toUpperCase()+t.slice(1)}</Text></Pressable>)}</ScrollView>
    {error?<Text style={styles.error}>{error}</Text>:null}{notice?<Text style={styles.notice}>{notice}</Text>:null}
    {busy?<ActivityIndicator color="#60a5fa" style={{margin:20}}/>:null}
    <View style={styles.content}>
      {tab==='overview'?<ScrollView><View style={styles.stats}><Stat label="Devices" value={summary.total_devices??summary.device_count}/><Stat label="Active" value={summary.active_devices}/><Stat label="Outstanding (UGX)" value={summary.outstanding_ugx}/><Stat label="Payments" value={summary.total_payments??summary.payment_count}/></View><Text style={styles.section}>Recent devices</Text>{(data.devices||[]).slice(0,8).map((item:AnyRecord,i:number)=><RecordCard key={item.imei||i} item={item} titleKey="customer_name"/>)}</ScrollView>:null}
      {tab==='notifications'?<View><Text style={styles.section}>Device notifications</Text><Text style={styles.muted}>Push alerts are delivered by the existing API when an application, payment, or device workflow changes. Keep this screen open to view notification banners.</Text><Button title="Enable / refresh push registration" onPress={()=>registerPush(token)}/></View>:null}
      {tab!=='overview'&&tab!=='notifications'?<FlatList data={list} keyExtractor={(item:any,i)=>String(item.id||item.imei||item.email||i)} renderItem={({item}:any)=><View><RecordCard item={item} titleKey={tab==='devices'?'customer_name':tab==='retailers'?'name':tab==='applications'?'customer_name':tab==='payments'?'customer_name':'plan_name'}/>{tab==='applications'&&item.status==='pending'?<Button title="Review application and ID" onPress={()=>openApplicationReview(item)}/>:null}</View>} ListEmptyComponent={<Text style={styles.muted}>No records returned for this section.</Text>}/>:null}
    </View>
    <View style={styles.bottom}><Button title="Refresh data" onPress={()=>load()} disabled={busy}/></View>
    <Modal visible={Boolean(selectedApplication)} transparent animationType="slide" onRequestClose={()=>setSelectedApplication(null)}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.reviewModal} contentContainerStyle={{padding:18}}>
          <Text style={styles.heading}>Customer application review</Text>
          {selectedApplication?<><Text style={styles.section}>{selectedApplication.customer?.full_name||'Customer'}</Text>
          <Text style={styles.muted}>Phone: {selectedApplication.customer?.phone||'—'}</Text>
          <Text style={styles.muted}>NIN: {selectedApplication.customer?.nin||'—'}</Text>
          <Text style={styles.muted}>IMEI: {selectedApplication.device?.imei||'—'}</Text>
          <Text style={styles.muted}>Device: {selectedApplication.device?.device_model||'—'}</Text>
          <Text style={styles.muted}>Plan: {selectedApplication.plan_name||'—'}</Text>
          <Text style={styles.muted}>Initial deposit: UGX {Number(selectedApplication.deposit_amount_ugx||0).toLocaleString('en-UG')}</Text>
          <Text style={styles.muted}>Deposit paid: UGX {Number(selectedApplication.deposit_paid_ugx||0).toLocaleString('en-UG')}</Text>
          <Text style={styles.section}>National ID verification</Text>
          {reviewLoading?<ActivityIndicator color="#60a5fa"/>:<View style={styles.idImages}>
            <View style={styles.idImageBox}><Text style={styles.label}>Front</Text>{idFrontPreview?<Image source={{uri:idFrontPreview}} style={styles.idImage} resizeMode="contain"/>:<Text style={styles.muted}>Front image unavailable</Text>}</View>
            <View style={styles.idImageBox}><Text style={styles.label}>Back</Text>{idBackPreview?<Image source={{uri:idBackPreview}} style={styles.idImage} resizeMode="contain"/>:<Text style={styles.muted}>Back image unavailable</Text>}</View>
          </View>}
          <Text style={styles.label}>Rejection reason (if rejecting)</Text>
          <TextInput value={reviewReason} onChangeText={setReviewReason} multiline style={[styles.input,{minHeight:72,textAlignVertical:'top'}]}/>
          <Button title="Approve and send deposit prompt" onPress={()=>reviewApplication(String(selectedApplication.id),'approve')} disabled={reviewLoading}/>
          <Button title="Reject application" secondary onPress={()=>reviewApplication(String(selectedApplication.id),'reject')} disabled={reviewLoading||!reviewReason.trim()}/>
          </>:null}
          <Button title="Close review" secondary onPress={()=>setSelectedApplication(null)}/>
        </ScrollView>
      </View>
    </Modal>

  </SafeAreaView>;
}

const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:'#f5f6f8'},authWrap:{flex:1,justifyContent:'center',padding:24,gap:14},
  brand:{flexDirection:'row',alignItems:'center',gap:12,marginBottom:12},brandMark:{width:48,height:48,borderRadius:15,backgroundColor:'#0F62FE',color:'#ffffff',textAlign:'center',textAlignVertical:'center',fontSize:26,fontWeight:'900',overflow:'hidden'},
  eyebrow:{color:'#0F62FE',fontSize:11,fontWeight:'800',letterSpacing:2},heading:{color:'#1a1a1a',fontSize:23,fontWeight:'800'},muted:{color:'#666666',fontSize:13,lineHeight:19},
  label:{color:'#666666',fontSize:13,fontWeight:'700'},input:{backgroundColor:'#ffffff',borderColor:'#e0e0e0',borderWidth:1,borderRadius:12,padding:14,color:'#1a1a1a'},
  button:{backgroundColor:'#0F62FE',paddingVertical:12,paddingHorizontal:16,borderRadius:12,alignItems:'center',marginVertical:4},secondary:{backgroundColor:'#ffffff',borderWidth:1,borderColor:'#e0e0e0'},disabled:{opacity:.5},buttonText:{color:'#ffffff',fontWeight:'800'},
  error:{color:'#721c24',backgroundColor:'#f8d7da',padding:10,borderRadius:9,margin:10},notice:{color:'#0F62FE',backgroundColor:'#eaf1ff',padding:10,borderRadius:9,margin:10},
  top:{padding:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},tabs:{maxHeight:54,flexGrow:0,paddingHorizontal:10},tab:{padding:12,marginHorizontal:4,borderRadius:10,backgroundColor:'#ffffff'},tabActive:{backgroundColor:'#eaf1ff',borderBottomWidth:2,borderBottomColor:'#0F62FE'},tabText:{color:'#666666',fontWeight:'700'},tabTextActive:{color:'#0F62FE'},
  content:{flex:1,paddingHorizontal:14,paddingTop:8},stats:{flexDirection:'row',flexWrap:'wrap',gap:10},stat:{width:'48%',backgroundColor:'#ffffff',borderRadius:14,padding:14,marginBottom:4},statValue:{color:'#1a1a1a',fontSize:22,fontWeight:'900',marginTop:6},
  modalBackdrop:{flex:1,backgroundColor:'rgba(0,0,0,0.5)',justifyContent:'center',padding:14},reviewModal:{maxHeight:'92%',backgroundColor:'#ffffff',borderRadius:18},idImages:{flexDirection:'row',gap:10},idImageBox:{flex:1,minWidth:0},idImage:{width:'100%',height:160,backgroundColor:'#fff',borderRadius:8,marginTop:6},
  section:{color:'#1a1a1a',fontWeight:'800',fontSize:17,marginVertical:14},record:{backgroundColor:'#ffffff',borderColor:'#e0e0e0',borderWidth:1,borderRadius:12,padding:13,marginBottom:9},recordTitle:{color:'#1a1a1a',fontWeight:'800',fontSize:14},actions:{flexDirection:'row',gap:8,marginBottom:10},bottom:{padding:12,borderTopWidth:1,borderTopColor:'#e0e0e0'}
});
