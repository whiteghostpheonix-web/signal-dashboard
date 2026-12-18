import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable,
  SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import { CameraView, useCameraPermissions } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';

const API = 'https://device-finance-api.whiteghostpheonix.workers.dev';
const TOKEN_KEY = 'signal_retailer_session';
const EMAIL_KEY = 'signal_retailer_email';
type AnyRecord = Record<string, any>;
type Tab = 'overview'|'onboard'|'applications'|'payments'|'commissions'|'catalog'|'notifications'|'profile';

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
function validImei(value:string){const s=String(value||'').replace(/\D/g,'');if(!/^\d{15}$/.test(s))return false;let sum=0;for(let i=0;i<s.length;i++){let n=Number(s[i]);if(i%2===1){n*=2;if(n>9)n-=9;}sum+=n;}return sum%10===0;}

export default function App(){
  const [cameraPermission,requestCameraPermission]=useCameraPermissions();
  const [scanVisible,setScanVisible]=useState(false);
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
  const [customerName,setCustomerName]=useState('');
  const [customerPhone,setCustomerPhone]=useState('');
  const [customerNin,setCustomerNin]=useState('');
  const [deviceImei,setDeviceImei]=useState('');
  const [selectedDeviceId,setSelectedDeviceId]=useState('');
  const [selectedPlanId,setSelectedPlanId]=useState('');
  const [idFront,setIdFront]=useState('');
  const [idBack,setIdBack]=useState('');
  const [guarantorName,setGuarantorName]=useState('');
  const [guarantorPhone,setGuarantorPhone]=useState('');
  const [guarantorRelationship,setGuarantorRelationship]=useState('');
  const [withdrawAmount,setWithdrawAmount]=useState('');
  const [provisionBusy,setProvisionBusy]=useState('');
  const [provisioningPayload,setProvisioningPayload]=useState('');
  const [provisioningImei,setProvisioningImei]=useState('');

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
      if(!nativeToken.data)throw new Error('Android did not return an FCM device token.');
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

  async function openImeiScanner(){
    if(!cameraPermission?.granted){
      const permission=await requestCameraPermission();
      if(!permission.granted){setError('Camera permission is required to scan the device IMEI.');return;}
    }
    setError('');setScanVisible(true);
  }
  function handleImeiBarcode(event:{data:string}){
    const digits=String(event.data||'').replace(/\\D/g,'');
    if(validImei(digits)){
      setDeviceImei(digits);setScanVisible(false);setError('');setNotice('IMEI barcode scanned and checksum verified.');
    }else{
      setError('The scanned barcode is not a valid 15-digit IMEI. Scan the device IMEI barcode again or enter it manually.');
    }
  }

  async function chooseDevice(item:AnyRecord){
    setSelectedDeviceId(String(item.id));setSelectedPlanId('');setError('');
    try{
      const rows=await api('/api/retailer/plans?catalog_device_id='+encodeURIComponent(String(item.id)),token);
      setPlans(Array.isArray(rows)?rows:[]);
    }catch(e:any){setError(e.message);}
  }
  async function captureId(side:'front'|'back'){
    try{
      const permission=await ImagePicker.requestCameraPermissionsAsync();
      if(!permission.granted){setError('Camera permission is required to capture the customer ID.');return;}
      const result=await ImagePicker.launchCameraAsync({mediaTypes:['images'],allowsEditing:true,quality:0.65,base64:true});
      if(result.canceled||!result.assets?.[0]?.base64)return;
      const asset=result.assets[0],mime=asset.mimeType||'image/jpeg';
      const dataUrl='data:'+mime+';base64,'+asset.base64;
      if(side==='front')setIdFront(dataUrl);else setIdBack(dataUrl);
      setNotice('Customer ID '+side+' image captured.');
    }catch(e:any){setError(e.message||'Camera capture failed.');}
  }
  async function submitApplication(){
    setError('');setNotice('');
    const digits=deviceImei.replace(/\D/g,'');
    if(!validImei(digits)){setError('Enter a valid 15-digit IMEI with a correct check digit.');return;}
    if(!idFront||!idBack){setError('Capture both sides of the customer national ID.');return;}
    if(!selectedDeviceId||!selectedPlanId){setError('Select a device model and financing plan.');return;}
    if([guarantorName,guarantorPhone,guarantorRelationship].some(Boolean)&&![guarantorName,guarantorPhone,guarantorRelationship].every(Boolean)){setError('Complete guarantor name, contact and relationship, or leave all three blank.');return;}
    setBusy(true);
    try{
      const customer={full_name:customerName.trim(),phone:customerPhone.trim(),nin:customerNin.trim().toUpperCase(),id_front_base64:idFront,id_back_base64:idBack};
      const guarantors=guarantorName||guarantorPhone||guarantorRelationship?[{full_name:guarantorName.trim(),phone:guarantorPhone.trim(),relationship:guarantorRelationship.trim()}]:[];
      const device=catalog.find(x=>String(x.id)===selectedDeviceId);
      await api('/api/retailer/applications',token,{method:'POST',body:JSON.stringify({
        customer,guarantors,device:{imei:digits,device_model:device?.device_model||'',device_type:device?.device_type||'Smartphone',catalog_device_id:Number(selectedDeviceId)},
        catalog_device_id:Number(selectedDeviceId),plan_id:Number(selectedPlanId)
      })});
      setNotice('Customer application submitted for Admin review.');
      setCustomerName('');setCustomerPhone('');setCustomerNin('');setDeviceImei('');setSelectedDeviceId('');setSelectedPlanId('');
      setIdFront('');setIdBack('');setGuarantorName('');setGuarantorPhone('');setGuarantorRelationship('');
      await load();setTab('applications');
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  }

  async function requestWithdrawal(){
    const amount=Number(withdrawAmount);
    if(!Number.isSafeInteger(amount)||amount<=0){setError('Enter a valid whole-number withdrawal amount.');return;}
    if(amount>Number(commission.available_ugx||0)){setError('The requested amount is higher than your available commission.');return;}
    setBusy(true);setError('');setNotice('');
    try{
      await api('/api/retailer/withdrawals',token,{method:'POST',body:JSON.stringify({amount_ugx:amount})});
      setWithdrawAmount('');setNotice('Withdrawal request sent to Admin for review.');await load();
    }catch(e:any){setError(e.message);}finally{setBusy(false);}
  }

  async function startProvisioning(application:AnyRecord){
    setProvisionBusy(String(application.id));setError('');setNotice('');
    try{
      const result=await api('/api/retailer/applications/'+encodeURIComponent(String(application.id))+'/provision',token,{method:'POST',body:JSON.stringify({})});
      if(result?.already_provisioned){setNotice('This device is already enrolled.');await load();return;}
      if(!result?.enrollment_token)throw new Error('The server did not return a one-time enrollment credential.');
      const release=await api('/api/apk/latest');
      const apkUrl=new URL(String(release?.apk_url||''));
      const apkName=apkUrl.pathname.split('/').pop()||'';
      if(apkUrl.protocol!=='https:'||apkUrl.host!=='device-finance-api.whiteghostpheonix.workers.dev'||!/^signal-dpc-v[0-9.]+\.apk$/.test(apkName)){
        throw new Error('The latest verified DPC installer URL failed its security check.');
      }
      const checksum=String(release?.sha256_base64||'').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
      if(!/^[A-Za-z0-9_-]{43}$/.test(checksum))throw new Error('The published DPC installer checksum is invalid.');
      const today=new Date();
      const startDate=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
      const payload={
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME':'ug.co.signalelectronics.devicefinance/.SignalDeviceAdminReceiver',
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION':apkUrl.toString(),
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM':checksum,
        'android.app.extra.PROVISIONING_DEVICE_ADMIN_MINIMUM_VERSION_CODE':Number.isSafeInteger(Number(release?.version_code))&&Number(release.version_code)>0?Number(release.version_code):33,
        'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED':true,
        'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE':{
          server_url:API,
          imei:String(result.device_imei||application.device?.imei||''),
          enrollment_token:result.enrollment_token,
          pending_plan_id:String(application.plan?.id||application.plan_id||''),
          start_date:startDate
        }
      };
      setProvisioningImei(String(result.device_imei||application.device?.imei||'device'));
      setProvisioningPayload(JSON.stringify(payload));
      setNotice('Secure one-time DPC provisioning QR is ready. Complete setup within 24 hours.');
    }catch(e:any){setError(e.message||'Could not prepare secure provisioning QR.');}
    finally{setProvisionBusy('');}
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
  const tabs:Tab[]=['overview','onboard','applications','payments','commissions','catalog','notifications','profile'];
  return <SafeAreaView style={styles.safe}>
    <View style={styles.top}><View><Text style={styles.eyebrow}>SIGNAL ELECTRONICS</Text><Text style={styles.heading}>Retailer workspace</Text><Text style={styles.muted}>{profile?.name||email}</Text></View><Button title="Sign out" secondary onPress={logout}/></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs}>{tabs.map(t=><Pressable key={t} onPress={()=>setTab(t)} style={[styles.tab,tab===t&&styles.tabActive]}><Text style={[styles.tabText,tab===t&&styles.tabTextActive]}>{t[0].toUpperCase()+t.slice(1)}</Text></Pressable>)}</ScrollView>
    {error?<Text style={styles.error}>{error}</Text>:null}{notice?<Text style={styles.notice}>{notice}</Text>:null}
    {busy?<ActivityIndicator color="#60a5fa" style={{margin:18}}/>:null}
    <View style={styles.content}>
      {tab==='overview'?<ScrollView><View style={styles.stats}><Stat label="Applications" value={applications.length}/><Stat label="Customer devices" value={(payments.devices||[]).length}/><Stat label="Collected (UGX)" value={summary.collected_ugx}/><Stat label="Available commission" value={money(commission.available_ugx)}/></View><Text style={styles.section}>Latest applications</Text>{applications.slice(0,8).map((item,i)=><Card key={item.id||i} item={item}/>)}</ScrollView>:null}
      {tab==='onboard'?<ScrollView style={{flex:1}}>
        <View style={styles.record}>
          <Text style={styles.section}>Customer identity</Text>
          <Text style={styles.label}>Customer full name</Text><TextInput value={customerName} onChangeText={setCustomerName} style={styles.input} placeholder="Full legal name" placeholderTextColor="#718096"/>
          <Text style={styles.label}>Customer phone number</Text><TextInput value={customerPhone} onChangeText={setCustomerPhone} keyboardType="phone-pad" style={styles.input} placeholder="07… or 256…" placeholderTextColor="#718096"/>
          <Text style={styles.label}>Uganda NIN</Text><TextInput value={customerNin} onChangeText={setCustomerNin} autoCapitalize="characters" style={styles.input} placeholder="CM/CF + 12 characters" placeholderTextColor="#718096"/>
          <Button title={idFront?'Retake ID front':'Capture ID front'} onPress={()=>captureId('front')}/>
          <Text style={styles.muted}>{idFront?'Front image captured':'Front image required'}</Text>
          <Button title={idBack?'Retake ID back':'Capture ID back'} secondary onPress={()=>captureId('back')}/>
          <Text style={styles.muted}>{idBack?'Back image captured':'Back image required'}</Text>
        </View>
        <View style={styles.record}>
          <Text style={styles.section}>Device and financing plan</Text>
          <Text style={styles.label}>Select device model</Text>
          {catalog.map((item:any)=><Pressable key={item.id} onPress={()=>chooseDevice(item)} style={[styles.choice,selectedDeviceId===String(item.id)&&styles.choiceActive]}><Text style={styles.recordTitle}>{item.device_model}</Text><Text style={styles.muted}>{money(item.selling_price_ugx)}</Text></Pressable>)}
          <Text style={styles.label}>15-digit IMEI</Text><TextInput value={deviceImei} onChangeText={setDeviceImei} keyboardType="number-pad" maxLength={15} style={styles.input} placeholder="Enter or scan IMEI" placeholderTextColor="#718096"/><Button title="Scan IMEI barcode" secondary onPress={openImeiScanner}/>
          <Text style={styles.label}>Select financing plan</Text>
          {plans.map((item:any)=><Pressable key={item.id} onPress={()=>setSelectedPlanId(String(item.id))} style={[styles.choice,selectedPlanId===String(item.id)&&styles.choiceActive]}><Text style={styles.recordTitle}>{item.plan_name}</Text><Text style={styles.muted}>{money(item.total_amount_ugx)} · {item.frequency}</Text></Pressable>)}
        </View>
        <View style={styles.record}>
          <Text style={styles.section}>Optional guarantor</Text>
          <Text style={styles.label}>Guarantor name</Text><TextInput value={guarantorName} onChangeText={setGuarantorName} style={styles.input} placeholder="Full name" placeholderTextColor="#718096"/>
          <Text style={styles.label}>Guarantor contact</Text><TextInput value={guarantorPhone} onChangeText={setGuarantorPhone} keyboardType="phone-pad" style={styles.input} placeholder="Phone number" placeholderTextColor="#718096"/>
          <Text style={styles.label}>Relationship</Text><TextInput value={guarantorRelationship} onChangeText={setGuarantorRelationship} style={styles.input} placeholder="Relationship to customer" placeholderTextColor="#718096"/>
        </View>
        <Button title={busy?'Submitting…':'Submit for Admin review'} onPress={submitApplication} disabled={busy}/>
      </ScrollView>:null}
      {tab==='profile'?<ScrollView><View style={styles.record}><Text style={styles.recordTitle}>{profile?.name||'Retailer profile'}</Text><Text style={styles.muted}>{profile?.email||email}</Text><Text style={styles.muted}>{profile?.phone||''}</Text><Text style={styles.muted}>Organisation: {profile?.org_id||'Assigned by admin'}</Text><Text style={styles.muted}>KYC: {profile?.kyc_verified?'Verified':'Managed by Admin'}</Text></View><Button title="Refresh push registration" onPress={()=>registerPush(token)}/></ScrollView>:null}
      {tab!=='overview'&&tab!=='profile'?<FlatList data={list} keyExtractor={(item:any,i)=>String(item.id||item.imei||item.reference||i)} renderItem={({item}:any)=><View><Card item={item}/>{tab==='applications'&&item.status==='ready_to_provision'?<Button title={provisionBusy===String(item.id)?'Preparing secure QR…':'Prepare DPC provisioning QR'} onPress={()=>startProvisioning(item)} disabled={Boolean(provisionBusy)}/>:null}</View>} ListEmptyComponent={<Text style={styles.muted}>No records returned for this section.</Text>}/>:null}
      {tab==='payments'?<Text style={styles.muted}>Collected: {money(summary.collected_ugx)} · Pending: {money(summary.pending_ugx)} · Failed: {money(summary.failed_ugx)}</Text>:null}
      {tab==='commissions'?<View><Text style={styles.muted}>Earned: {money(commission.earned_ugx)} · Available: {money(commission.available_ugx)}</Text><Text style={styles.label}>Request commission withdrawal (UGX)</Text><TextInput value={withdrawAmount} onChangeText={setWithdrawAmount} keyboardType="number-pad" style={styles.input} placeholder="Amount" placeholderTextColor="#718096"/><Button title={busy?'Sending…':'Request withdrawal'} onPress={requestWithdrawal} disabled={busy}/></View>:null}
      {tab==='notifications'?<Text style={styles.muted}>Push alerts are sent through the existing Firebase FCM integration when application, deposit, payment, and provisioning events occur.</Text>:null}
    </View>
    <View style={styles.bottom}><Button title="Refresh data" onPress={()=>load()} disabled={busy}/></View>
    <Modal visible={scanVisible} transparent animationType="slide" onRequestClose={()=>setScanVisible(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.heading}>Scan device IMEI</Text>
          <Text style={styles.muted}>Align the IMEI barcode inside the camera frame. Only a 15-digit IMEI with a valid checksum is accepted.</Text>
          <CameraView style={styles.cameraPreview} facing="back" barcodeScannerSettings={{barcodeTypes:['code128','ean13','ean8','upc_a','upc_e','qr']}} onBarcodeScanned={handleImeiBarcode}/>
          <Button title="Close scanner" secondary onPress={()=>setScanVisible(false)}/>
        </View>
      </View>
    </Modal>
    <Modal visible={Boolean(provisioningPayload)} transparent animationType="fade" onRequestClose={()=>setProvisioningPayload('')}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.heading}>Provision {provisioningImei}</Text>
          {provisioningPayload?<QRCode value={provisioningPayload} size={250} backgroundColor="#ffffff" color="#0b1422"/>:null}
          <Text style={styles.muted}>Confirm the customer deposit is paid. On the factory-reset Android device, start setup, tap the welcome screen six times, connect to the internet, then scan this QR.</Text>
          <Text style={styles.muted}>This QR contains a one-time 24-hour enrollment credential. Share it only with the customer completing setup.</Text>
          <Button title="Close QR" onPress={()=>setProvisioningPayload('')}/>
        </View>
      </View>
    </Modal>

  </SafeAreaView>;
}

const styles=StyleSheet.create({
  safe:{flex:1,backgroundColor:'#f5f6f8'},auth:{flex:1,justifyContent:'center',padding:24,gap:14},
  brand:{flexDirection:'row',alignItems:'center',gap:12,marginBottom:12},brandMark:{width:48,height:48,borderRadius:15,backgroundColor:'#0F62FE',color:'#ffffff',textAlign:'center',textAlignVertical:'center',fontSize:26,fontWeight:'900',overflow:'hidden'},
  eyebrow:{color:'#0F62FE',fontSize:11,fontWeight:'800',letterSpacing:2},heading:{color:'#1a1a1a',fontSize:22,fontWeight:'800'},muted:{color:'#666666',fontSize:13,lineHeight:19},
  label:{color:'#666666',fontSize:13,fontWeight:'700',marginTop:10},input:{backgroundColor:'#ffffff',borderColor:'#e0e0e0',borderWidth:1,borderRadius:12,padding:14,color:'#1a1a1a'},
  button:{backgroundColor:'#0F62FE',paddingVertical:12,paddingHorizontal:15,borderRadius:12,alignItems:'center',marginVertical:4},secondary:{backgroundColor:'#ffffff',borderWidth:1,borderColor:'#e0e0e0'},disabled:{opacity:.5},buttonText:{color:'#ffffff',fontWeight:'800'},
  error:{color:'#721c24',backgroundColor:'#f8d7da',padding:10,borderRadius:9,margin:10},notice:{color:'#0F62FE',backgroundColor:'#eaf1ff',padding:10,borderRadius:9,margin:10},
  top:{padding:16,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},tabs:{maxHeight:54,flexGrow:0,paddingHorizontal:10},tab:{padding:12,marginHorizontal:4,borderRadius:10,backgroundColor:'#ffffff'},tabActive:{backgroundColor:'#eaf1ff',borderBottomWidth:2,borderBottomColor:'#0F62FE'},tabText:{color:'#666666',fontWeight:'700'},tabTextActive:{color:'#0F62FE'},
  content:{flex:1,paddingHorizontal:14,paddingTop:8},stats:{flexDirection:'row',flexWrap:'wrap',gap:10},stat:{width:'48%',backgroundColor:'#ffffff',borderRadius:14,padding:14,marginBottom:4},statValue:{color:'#1a1a1a',fontSize:18,fontWeight:'900',marginTop:6},
  section:{color:'#1a1a1a',fontWeight:'800',fontSize:17,marginVertical:14},record:{backgroundColor:'#ffffff',borderColor:'#e0e0e0',borderWidth:1,borderRadius:12,padding:13,marginBottom:9},recordTitle:{color:'#1a1a1a',fontWeight:'800',fontSize:14},
  cameraPreview:{width:'100%',height:280,borderRadius:12,overflow:'hidden'},modalBackdrop:{flex:1,backgroundColor:'rgba(0,0,0,0.5)',justifyContent:'center',alignItems:'center',padding:18},modalCard:{width:'100%',maxWidth:380,backgroundColor:'#ffffff',borderRadius:18,padding:18,alignItems:'center',gap:14},
  choice:{backgroundColor:'#f8f9fa',borderColor:'#e0e0e0',borderWidth:1,borderRadius:10,padding:12,marginVertical:5},choiceActive:{borderColor:'#60a5fa',backgroundColor:'#eaf1ff'},
  bottom:{padding:12,borderTopWidth:1,borderTopColor:'#e0e0e0'}
});
