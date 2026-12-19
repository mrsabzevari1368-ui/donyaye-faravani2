package com.faravani.app;

import android.app.*;
import android.os.Bundle;
import android.content.*;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Typeface;
import android.media.MediaPlayer;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.view.Menu;
import android.view.MenuItem;
import org.json.JSONArray;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.widget.*;
import org.json.JSONObject;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String PREF="df_pro";
    private static final int GREEN=Color.rgb(7,82,218), GOLD=Color.rgb(0,211,183),
            BG=Color.rgb(232,240,255), INK=Color.rgb(20,48,120);
    private static final int PICK_TEXT=1, PICK_AUDIO=2, EXPORT_BACKUP=3, PICK_CONTENT=4, DOWNLOAD_CONTENT=5;
    private android.content.SharedPreferences p;
    private LinearLayout page;
    private MediaPlayer media;
    private Uri audioUri;
    private String currentPage="خانه";
    private String currentUser="";
    private String chatLog="";
    private LinearLayout serverContentPanel;
    private String pendingDownloadId="";
    private String pendingDownloadName="";
    private String pendingDownloadMime="application/octet-stream";
    private final ExecutorService network = Executors.newCachedThreadPool();
    private final NumberFormat nf=NumberFormat.getInstance(new Locale("fa","IR"));

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        p=getSharedPreferences(PREF,MODE_PRIVATE);
        String savedAudio=p.getString("audio_uri","");
        if(!savedAudio.isEmpty()) audioUri=Uri.parse(savedAudio);
        if(!p.getString("auth_token", "").isEmpty()) {
            applyDailyCredits();
            showPage("خانه");
        } else if(p.getBoolean("configured", false) && p.getBoolean("offline_mode", false)) {
            applyDailyCredits();
            showPage("خانه");
        } else {
            // A fresh installation starts locally; an online server is optional.
            if(!p.getBoolean("configured", false)) initializeLocalProfile();
            p.edit().putString("active_user","کاربر آفلاین")
                .putString("active_role","offline").putBoolean("offline_mode",true).apply();
            applyDailyCredits();
            showPage("خانه");
        }
    }

    private String date(long millis) {
        return new SimpleDateFormat("yyyy-MM-dd",Locale.US).format(new Date(millis));
    }
    private long parseDate(String s) {
        try { SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US); f.setTimeZone(TimeZone.getTimeZone("UTC")); return f.parse(s).getTime(); }
        catch(Exception e){ return System.currentTimeMillis(); }
    }
    private long amount(){ return p.getLong("daily_amount",0); }
    private long balance(){ return p.getLong("balance",0); }
    private String money(long v){ return nf.format(v)+" تومان"; }
    private long safeAdd(long a,long b){ try{return Math.addExact(a,b);}catch(Exception e){return Long.MAX_VALUE;} }

    private void applyDailyCredits() {
        String today=date(System.currentTimeMillis());
        String last=p.getString("last_credit_date",today);
        long days=Math.max(0,TimeUnit.MILLISECONDS.toDays(parseDate(today)-parseDate(last)));
        if(days>0) {
            long add;
            try { add=Math.multiplyExact(days,amount()); }
            catch(ArithmeticException ex){ add=Long.MAX_VALUE; }
            p.edit().putLong("balance",safeAdd(balance(),add))
                    .putLong("lifetime_credits",safeAdd(p.getLong("lifetime_credits",0),add))
                    .putString("last_credit_date",today).apply();
        }
    }

    private TextView label(String s,int size,int color,boolean bold) {
        TextView t=new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color);
        t.setGravity(Gravity.RIGHT); t.setTypeface(Typeface.DEFAULT,bold?Typeface.BOLD:Typeface.NORMAL);
        t.setPadding(8,9,8,9); return t;
    }
    private LinearLayout vertical() {
        LinearLayout l=new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(18,12,18,12); return l;
    }
    private void addButton(LinearLayout box,String title,Runnable run) {
        Button b=new Button(this); b.setText(title); b.setAllCaps(false); b.setTextColor(Color.WHITE);
        android.graphics.drawable.GradientDrawable shape=new android.graphics.drawable.GradientDrawable();
        shape.setColor(GREEN); shape.setCornerRadius(24f); shape.setStroke(2, GOLD);
        b.setBackground(shape); b.setElevation(7f); b.setPadding(14,10,14,10);
        b.setOnClickListener(v->run.run());
        LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(-1,-2); bp.setMargins(2,7,2,7); box.addView(b,bp);
    }
    private EditText field(String hint,boolean numeric) {
        EditText e=new EditText(this); e.setSingleLine(!numeric); e.setHint(hint);
        e.setGravity(Gravity.RIGHT); if(numeric)e.setInputType(2); return e;
    }
    private void showAuthGate() {
        LinearLayout box=vertical(); box.setBackgroundColor(BG);
        box.addView(label("دنیای فراوانی",29,GREEN,true));
        box.addView(label("به فضای حرفه‌ای یادگیری، رشد و فراوانی خوش آمدید",16,INK,false));
        box.addView(label("عضویت و ثبت‌نام کاملاً رایگان است",16,GOLD,true));
        EditText server=field("آدرس امن سرور (https://...)",false);
        server.setText(p.getString("server_url", "")); box.addView(server);
        EditText username=field("ایمیل",false); box.addView(username);
        EditText password=field("رمز عبور (حداقل ۸ نویسه)",false); password.setInputType( android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD); box.addView(password);
        addButton(box,"ورود به حساب",()->authRequest("login",server,username,password));
        addButton(box,"ثبت‌نام کاربر جدید",()->authRequest("register",server,username,password));
        addButton(box,"ادامه به‌صورت آفلاین",()->{
            p.edit().putString("server_url",server.getText().toString().trim()).putString("active_user","کاربر آفلاین")
                .putString("active_role","offline").putBoolean("offline_mode",true).apply();
            if(!p.getBoolean("configured",false)) initializeLocalProfile();
            applyDailyCredits(); showPage("خانه");
        });
        box.addView(label("برای ورود و ثبت‌نام آنلاین، نشانی HTTPS سرور باید تنظیم شده باشد. حالت آفلاین اطلاعات محلی را نگه می‌دارد.",12,GOLD,false));
        setContentView(box);
    }
    private void initializeLocalProfile(){
        String today=date(System.currentTimeMillis());
        p.edit().putBoolean("configured",true).putLong("daily_amount",0).putLong("balance",0)
            .putString("last_credit_date",today).putString("period_start",today).putString("course_start",today)
            .putInt("course_days",100).apply();
    }
    private void authRequest(String action, EditText server, EditText username, EditText password){
        String base=server.getText().toString().trim(), user=username.getText().toString().trim(), pass=password.getText().toString();
        if(!base.startsWith("https://") || base.length()<12){toast("آدرس سرور باید با https:// شروع شود.");return;}
        if(user.isEmpty() || pass.length()<8){toast("ایمیل/نام کاربری و رمز حداقل ۸ نویسه لازم است.");return;}
        p.edit().putString("server_url",base.replaceAll("/+$", "")).apply();
        try {
            JSONObject body=new JSONObject(); body.put("email",user); body.put("password",pass);
            requestJson("POST",base.replaceAll("/+$", "")+"/api/auth/"+action,body,null,(result,error)->{
                if(error!=null){toast("اتصال ناموفق: "+error);return;}
                try{
                    JSONObject data=result.getJSONObject("data");
                    p.edit().putString("auth_token",data.getString("token"))
                        .putString("active_user",data.optString("name",user))
                        .putString("active_role",data.optString("role","user"))
                        .putBoolean("offline_mode",false).apply();
                    if(!p.getBoolean("configured",false)) initializeLocalProfile();
                    applyDailyCredits(); showPage("خانه");
                }catch(Exception e){toast("پاسخ سرور قابل پردازش نیست.");}
            });
        }catch(Exception e){toast("ساخت درخواست ناموفق بود.");}
    }
    private interface ApiCallback { void done(JSONObject result,String error); }
    private void requestJson(String method,String url,JSONObject body,String token,ApiCallback callback){
        network.execute(()->{
            HttpURLConnection c=null; JSONObject result=null; String error=null;
            try{
                c=(HttpURLConnection)new URL(url).openConnection(); c.setRequestMethod(method); c.setConnectTimeout(12000); c.setReadTimeout(30000);
                c.setRequestProperty("Accept","application/json");
                if(token!=null&&!token.isEmpty())c.setRequestProperty("Authorization","Bearer "+token);
                if(body!=null){c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json; charset=utf-8");try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}}
                int code=c.getResponseCode(); InputStream in=(code>=200&&code<300)?c.getInputStream():c.getErrorStream();
                ByteArrayOutputStream out=new ByteArrayOutputStream(); byte[] buf=new byte[4096]; int n; while(in!=null&&(n=in.read(buf))>0)out.write(buf,0,n);
                result=new JSONObject(out.toString("UTF-8")); if(code<200||code>=300)error=result.optString("error","خطای سرور ("+code+")");
            }catch(Exception ex){error="سرور در دسترس نیست یا نشانی آن اشتباه است.";}finally{if(c!=null)c.disconnect();}
            JSONObject finalResult=result; String finalError=error; runOnUiThread(()->callback.done(finalResult,finalError));
        });
    }
    private android.graphics.drawable.GradientDrawable rounded(int[] colors,float radius,int strokeColor) {
        android.graphics.drawable.GradientDrawable d=new android.graphics.drawable.GradientDrawable(
            android.graphics.drawable.GradientDrawable.Orientation.TL_BR,colors);
        d.setCornerRadius(radius); if(strokeColor!=Color.TRANSPARENT)d.setStroke(2,strokeColor); return d;
    }
    private void featureCard(LinearLayout row,String icon,String title,int c1,int c2,String target) {
        LinearLayout card=new LinearLayout(this); card.setOrientation(1); card.setGravity(Gravity.CENTER);
        card.setPadding(8,10,8,10); card.setBackground(rounded(new int[]{Color.WHITE,Color.rgb(246,250,255)},30,Color.rgb(218,231,255)));
        card.setElevation(7f);
        TextView symbol=label(icon,32,Color.WHITE,true); symbol.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable circle=rounded(new int[]{c1,c2},100,Color.TRANSPARENT);
        symbol.setBackground(circle); symbol.setElevation(8f);
        LinearLayout.LayoutParams sp=new LinearLayout.LayoutParams(78,78); sp.bottomMargin=6; card.addView(symbol,sp);
        TextView t=label(title,16,Color.rgb(13,49,143),true); t.setGravity(Gravity.CENTER); card.addView(t);
        TextView go=label("❯",16,Color.WHITE,true); go.setGravity(Gravity.CENTER); go.setBackground(rounded(new int[]{Color.rgb(0,173,255),Color.rgb(0,222,190)},40,Color.TRANSPARENT));
        LinearLayout.LayoutParams gp=new LinearLayout.LayoutParams(30,30); gp.topMargin=4; card.addView(go,gp);
        card.setOnClickListener(v->showPage(target));
        LinearLayout.LayoutParams cp=new LinearLayout.LayoutParams(0,190,1); cp.setMargins(5,7,5,7); row.addView(card,cp);
    }
    private void showPage(String name) {
        currentPage=name;
        LinearLayout outer=new LinearLayout(this); outer.setOrientation(1); outer.setBackgroundColor(BG);
        LinearLayout head=new LinearLayout(this); head.setOrientation(1); head.setPadding(16,10,16,10);
        head.setBackground(rounded(new int[]{Color.rgb(5,70,202),Color.rgb(0,113,238)},0,Color.TRANSPARENT));
        LinearLayout headRow=new LinearLayout(this); headRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView profile=label("◉",27,Color.WHITE,true); profile.setGravity(Gravity.CENTER);
        profile.setBackground(rounded(new int[]{Color.WHITE,Color.rgb(228,255,255)},60,Color.TRANSPARENT));
        headRow.addView(profile,new LinearLayout.LayoutParams(48,48));
        Button menu=new Button(this); menu.setText("⌄  ☰"); menu.setTextSize(17); menu.setAllCaps(false); menu.setTextColor(Color.WHITE);
        menu.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(13,91,214)));
        menu.setOnClickListener(v->showAdvancedMenu(menu)); headRow.addView(menu);
        TextView brand=label("دنیای فراوانی   ✦",23,Color.WHITE,true); brand.setGravity(Gravity.RIGHT|Gravity.CENTER_VERTICAL);
        headRow.addView(brand,new LinearLayout.LayoutParams(0,-2,1)); head.addView(headRow);
        TextView status=label((isOnline()?"● آنلاین":"● آفلاین")+"   |   "+p.getString("active_user","مهمان"),11,Color.WHITE,false); head.addView(status);
        outer.addView(head);
        ScrollView scroll=new ScrollView(this); page=vertical(); page.setPadding(12,12,12,12); scroll.addView(page); outer.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        LinearLayout tabs=new LinearLayout(this); tabs.setPadding(8,7,8,7); tabs.setGravity(Gravity.CENTER); tabs.setBackground(rounded(new int[]{Color.rgb(0,91,228),Color.rgb(0,76,205)},60,Color.TRANSPARENT));
        String[] names={"پنل کاربری","خانه","راهنما"}; String[] targets={"پروفایل","خانه","دوره"};
        for(int i=0;i<names.length;i++){ final String target=targets[i]; Button b=new Button(this); b.setText((i==0?"▦  ":i==1?"⌂  ":"▤  ")+names[i]); b.setTextSize(12); b.setAllCaps(false); b.setTextColor(Color.WHITE);
            b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(i==1?Color.rgb(0,194,183):Color.rgb(0,91,218)));
            b.setOnClickListener(v->showPage(target)); LinearLayout.LayoutParams tp=new LinearLayout.LayoutParams(0,-2,1); tp.setMargins(3,0,3,0); tabs.addView(b,tp); }
        LinearLayout.LayoutParams navp=new LinearLayout.LayoutParams(-1,-2); navp.setMargins(8,5,8,10); outer.addView(tabs,navp); setContentView(outer);
        switch(name){
            case "کیف پول": wallet(); break; case "بازی": game100(); break; case "کتابخانه": library(); break;
            case "اهداف": goals(); break; case "شکرگزاری": gratitude(); break; case "دستاوردها": fulfillment(); break;
            case "مونوپولی": monopoly(); break; case "یادداشت": journal(); break; case "گزارش": reports(); break;
            case "دستیار": aiAssistant(); break; case "مدیریت": adminDashboard(); break; case "کاربران": usersPage(); break;
            case "دوره": course(); break; case "پروفایل": profile(); break; case "تنظیمات": settings(); break; default: home();
        }
    }
    private void home() {
        LinearLayout hero=new LinearLayout(this); hero.setOrientation(1); hero.setPadding(18,16,18,16);
        hero.setBackground(rounded(new int[]{Color.rgb(0,84,225),Color.rgb(0,207,191)},34,Color.TRANSPARENT)); hero.setElevation(9f);
        hero.addView(label("امروز، روزی تازه برای فراوانی است",18,Color.WHITE,true));
        String today=new SimpleDateFormat("yyyy/MM/dd",new Locale("fa","IR")).format(new Date());
        hero.addView(label("امروز: "+today,14,Color.WHITE,true));
        long start=parseDate(p.getString("course_start",date(System.currentTimeMillis())));
        int day=(int)Math.max(1,Math.min(100,TimeUnit.MILLISECONDS.toDays(System.currentTimeMillis()-start)+1));
        hero.addView(label("روز شمار برنامه ۱۰۰ روزه",15,Color.WHITE,true));
        hero.addView(label("روز "+nf.format(day)+" از ۱۰۰",32,Color.WHITE,true));
        page.addView(hero);
        page.addView(label("مسیر رشد و فراوانی",20,INK,true));
        LinearLayout r1=new LinearLayout(this); r1.setOrientation(0);
        featureCard(r1,"🛒","ثبت خرید امروز",Color.rgb(153,64,255),Color.rgb(80,35,200),"بازی");
        featureCard(r1,"📈","ثبت پیشرفت‌ها",Color.rgb(0,180,255),Color.rgb(0,91,220),"گزارش"); page.addView(r1);
        LinearLayout r2=new LinearLayout(this); r2.setOrientation(0);
        featureCard(r2,"📝","یادداشت‌ها",Color.rgb(65,218,91),Color.rgb(0,166,110),"یادداشت");
        featureCard(r2,"🧘","تمرینات ذهنی",Color.rgb(255,191,0),Color.rgb(255,111,0),"شکرگزاری"); page.addView(r2);
        LinearLayout r3=new LinearLayout(this); r3.setOrientation(0);
        featureCard(r3,"🎁","جوایز و پاداش‌ها",Color.rgb(255,85,139),Color.rgb(214,34,112),"دستاوردها");
        featureCard(r3,"⚙","تنظیمات",Color.rgb(0,213,196),Color.rgb(0,139,171),"تنظیمات"); page.addView(r3);
        LinearLayout wallet=new LinearLayout(this); wallet.setOrientation(1); wallet.setPadding(16,12,16,12);
        wallet.setBackground(rounded(new int[]{Color.rgb(7,80,216),Color.rgb(0,151,232)},26,Color.TRANSPARENT));
        wallet.addView(label("کیف پول فراوانی",17,Color.WHITE,true)); wallet.addView(label(money(balance()),25,Color.WHITE,true));
        wallet.addView(label("اعتبار روزانه: "+money(amount()),14,Color.WHITE,false)); wallet.setOnClickListener(v->showPage("کیف پول"));
        LinearLayout.LayoutParams wp=new LinearLayout.LayoutParams(-1,-2); wp.setMargins(5,12,5,12); page.addView(wallet,wp);
        LinearLayout banner=new LinearLayout(this); banner.setPadding(14,15,14,15); banner.setGravity(Gravity.CENTER);
        banner.setBackground(rounded(new int[]{Color.rgb(255,218,123),Color.rgb(255,247,218)},24,Color.TRANSPARENT));
        TextView motto=label("با ذهنی مثبت، هر روز یک قدم به سوی فراوانی بردارید...",17,Color.rgb(13,49,143),true); motto.setGravity(Gravity.CENTER); banner.addView(motto); page.addView(banner);
        addButton(page,"پشتیبانی و دستیار هوشمند",()->showPage("دستیار"));
        addButton(page,"کتابخانه و دوره‌های آموزشی",()->showPage("کتابخانه"));
    }

    // ---------------- بازی فراوانی ۱۰۰ روزه ----------------
    private long gameBase() { return p.getLong("game_base",0); }
    private long gameRemaining() { return p.getLong("game_remaining",0); }
    private int gameDay() { return p.getInt("game_day",1); }

    private long gameDayAmount(int day) {
        try { return Math.multiplyExact(gameBase(), (long)day); }
        catch (ArithmeticException ex) { return Long.MAX_VALUE; }
    }

    // Rollover is evaluated whenever the game page is opened.
    // A fully spent day advances only if the app is opened the following calendar day.
    // Any leftover, or a gap of more than one day, restarts the game at day 1.
    private void applyGameRollover() {
        if (!p.getBoolean("game_started",false) || p.getBoolean("game_complete",false)) return;
        String today=date(System.currentTimeMillis());
        String last=p.getString("game_date",today);
        long passed=Math.max(0,TimeUnit.MILLISECONDS.toDays(parseDate(today)-parseDate(last)));
        if (passed<=0) return;

        if (passed==1 && gameRemaining()==0) {
            if (gameDay()>=100) {
                p.edit().putBoolean("game_complete",true).putString("game_date",today).apply();
                return;
            }
            int next=gameDay()+1;
            p.edit().putInt("game_day",next).putLong("game_remaining",gameDayAmount(next))
                .putString("game_date",today).apply();
        } else {
            // The course restarts; purchases from the previous attempt remain in history.
            p.edit().putInt("game_day",1).putLong("game_remaining",gameBase())
                .putString("game_date",today).putString("game_items","").apply();
        }
    }

    private String normalizeGameItem(String value) {
        String s=value.trim().toLowerCase(Locale.ROOT)
            .replace('ي','ی').replace('ك','ک');
        StringBuilder out=new StringBuilder();
        boolean previousSpace=false;
        for(int i=0;i<s.length();i++) {
            char c=s.charAt(i);
            int digit=Character.digit(c,10);
            if(digit>=0) c=(char)('0'+digit);
            if(Character.isWhitespace(c)) {
                if(!previousSpace) out.append(' ');
                previousSpace=true;
            } else {
                out.append(c);
                previousSpace=false;
            }
        }
        return out.toString().trim();
    }

    private void game100() {
        applyGameRollover();
        page.addView(label("بازی فراوانی ۱۰۰ روزه",23,GREEN,true));
        page.addView(label("در این بازی، اعتبار هر روز باید تا پایان همان روز کاملاً خرج شود. این مبلغ پس‌اندازشدنی یا قابل انتقال نیست.",14,INK,false));

        if (!p.getBoolean("game_started",false)) {
            page.addView(label("برای شروع، مبلغ روز اول را فقط یک‌بار تعیین کن. این مبلغ تا پایان دوره ثابت می‌ماند.",16,GREEN,true));
            EditText base=field("مبلغ روز اول به تومان",true);
            page.addView(base);
            addButton(page,"شروع بازی ۱۰۰ روزه",()->{
                try {
                    long v=Long.parseLong(base.getText().toString().trim());
                    if(v<=0) throw new Exception();
                    String now=date(System.currentTimeMillis());
                    p.edit().putBoolean("game_started",true).putBoolean("game_complete",false)
                        .putLong("game_base",v).putInt("game_day",1).putLong("game_remaining",v)
                        .putString("game_date",now).putString("game_history","").putString("game_items","").apply();
                    showPage("بازی");
                } catch(Exception ex) { toast("مبلغ روز اول را درست وارد کن."); }
            });
            return;
        }

        if (p.getBoolean("game_complete",false)) {
            page.addView(label("تبریک! هر ۱۰۰ روز بازی را کامل کردی.",20,GREEN,true));
            page.addView(label("مبلغ پایه دوره بعد نیز همان مبلغ اولیه خواهد بود.",14,INK,false));
            addButton(page,"شروع دوره ۱۰۰ روزه جدید",()->{
                String now=date(System.currentTimeMillis());
                p.edit().putBoolean("game_complete",false).putInt("game_day",1)
                    .putLong("game_remaining",gameBase()).putString("game_date",now)
                    .putString("game_items","").apply();
                showPage("بازی");
            });
            showGameHistory();
            return;
        }

        int day=gameDay();
        long daily=gameDayAmount(day);
        page.addView(label("روز "+day+" از ۱۰۰",20,GREEN,true));
        page.addView(label("مبلغ پایه روز اول: "+money(gameBase()),15,INK,false));
        page.addView(label("اعتبار امروز: "+money(daily),17,GOLD,true));
        page.addView(label("مانده قابل خرج امروز: "+money(gameRemaining()),22,GREEN,true));
        page.addView(label("اگر تا پایان روز حتی بخشی از مبلغ باقی بماند یا خریدی ثبت نشود، بازی از روز اول شروع می‌شود.",13,Color.RED,true));

        EditText item=field("نام دقیق کالا یا خدمت",false);
        EditText cost=field("مبلغ خرید به تومان",true);
        page.addView(item); page.addView(cost);
        addButton(page,"ثبت خرید",()->{
            String previousGameDate=p.getString("game_date",date(System.currentTimeMillis()));
            applyGameRollover();
            if(!previousGameDate.equals(date(System.currentTimeMillis()))) {
                toast("روز بازی تغییر کرده است؛ موجودی و قوانین روز جدید به‌روزرسانی شد.");
                showPage("بازی");
                return;
            }
            String name=item.getText().toString().trim();
            try {
                long value=Long.parseLong(cost.getText().toString().trim());
                long remaining=gameRemaining();
                if(name.isEmpty() || value<=0) { toast("نام کالا و مبلغ معتبر وارد کن."); return; }
                if(value>remaining) { toast("مبلغ خرید از اعتبار باقی‌مانده امروز بیشتر است."); return; }

                String items=p.getString("game_items","");
                String normalizedName=normalizeGameItem(name);
                for(String old:items.split("\\n")) {
                    if(!old.trim().isEmpty() && normalizeGameItem(old).equals(normalizedName)) {
                        toast("این کالا قبلاً در همین دوره ثبت شده و خرید دوباره آن مجاز نیست."); return;
                    }
                }
                long newRemaining=remaining-value;
                String line="روز "+day+" | "+name+" | "+money(value);
                String history=p.getString("game_history","");
                history=history.isEmpty()?line:history+"\n"+line;
                items=items.isEmpty()?name:items+"\n"+name;
                SharedPreferences.Editor ed=p.edit().putLong("game_remaining",newRemaining)
                    .putString("game_items",items).putString("game_history",history);
                if(day==100 && newRemaining==0) ed.putBoolean("game_complete",true);
                ed.apply();
                if(newRemaining==0) {
                    if(day==100) toast("آفرین! بازی ۱۰۰ روزه را کامل کردی.");
                    else toast("عالی! تمام اعتبار امروز خرج شد. فردا روز بعدی بازی آغاز می‌شود.");
                } else toast("خرید ثبت شد. مانده امروز: "+money(newRemaining));
                showPage("بازی");
            } catch(Exception ex) { toast("مبلغ خرید را به‌صورت عددی وارد کن."); }
        });

        page.addView(label("خریدهای ثبت‌شده در این دوره",18,GREEN,true));
        String items=p.getString("game_items","");
        if(items.isEmpty()) page.addView(label("هنوز خریدی ثبت نشده است.",13,INK,false));
        else for(String one:items.split("\\n")) page.addView(label("• "+one,14,INK,false));

        addButton(page,"شروع دوباره بازی از روز اول",()->new AlertDialog.Builder(this)
            .setTitle("شروع دوباره؟")
            .setMessage("پیشرفت این دوره از ابتدا آغاز می‌شود. مبلغ پایه حفظ می‌شود و تاریخچه خریدهای قبلی باقی می‌ماند.")
            .setPositiveButton("شروع دوباره",(d,w)->{
                String now=date(System.currentTimeMillis());
                p.edit().putBoolean("game_complete",false).putInt("game_day",1)
                    .putLong("game_remaining",gameBase()).putString("game_date",now)
                    .putString("game_items","").apply();
                showPage("بازی");
            }).setNegativeButton("انصراف",null).show());
        showGameHistory();
    }

    private void showGameHistory() {
        page.addView(label("تاریخچه همه خریدها",18,GREEN,true));
        String history=p.getString("game_history","");
        if(history.isEmpty()) page.addView(label("هنوز خریدی ثبت نشده است.",13,INK,false));
        else for(String line:history.split("\\n")) page.addView(label("• "+line,13,INK,false));
    }
    // ------------------------------------------------------


    // ---------------- نسخه 4: شکرگزاری، دفتر تحقق خواسته‌ها و مونوپولی ----------------
    private void gratitude() {
        page.addView(label("دفتر شکرگزاری روزانه",23,GREEN,true));
        page.addView(label("هر روز سه نعمت یا اتفاق مثبت را ثبت کن.",14,INK,false));
        String key="gratitude_"+date(System.currentTimeMillis());
        String[] old=p.getString(key,"\n\n").split("\n",-1);
        EditText[] entries=new EditText[3];
        for(int i=0;i<3;i++){
            page.addView(label("نعمت شماره "+(i+1),16,GOLD,true));
            entries[i]=new EditText(this); entries[i].setGravity(Gravity.TOP|Gravity.RIGHT);
            entries[i].setMinLines(2); entries[i].setHint("امروز بابت چه چیزی سپاسگزارم؟");
            if(i<old.length) entries[i].setText(old[i]); page.addView(entries[i]);
        }
        addButton(page,"ذخیره سه مورد شکرگزاری",()->{
            StringBuilder b=new StringBuilder(); for(int i=0;i<3;i++){if(i>0)b.append("\n");b.append(entries[i].getText().toString().trim());}
            if(entries[0].getText().toString().trim().isEmpty()||entries[1].getText().toString().trim().isEmpty()||entries[2].getText().toString().trim().isEmpty()){toast("لطفاً هر سه مورد را تکمیل کن.");return;}
            p.edit().putString(key,b.toString()).apply();toast("سه مورد شکرگزاری ذخیره شد.");
        });
        page.addView(label("سوابق روزهای گذشته در حافظه همین دستگاه نگهداری می‌شوند.",12,GOLD,false));
    }
    private void fulfillment() {
        page.addView(label("دفتر تحقق خواسته‌ها و پیشرفت‌ها",23,GREEN,true));
        page.addView(label("خواسته‌ها، فرصت‌ها و اتفاق‌های مثبتی را که تجربه می‌کنی ثبت کن.",14,INK,false));
        EditText title=field("عنوان دستاورد یا خواسته",false); page.addView(title);
        EditText detail=new EditText(this); detail.setGravity(Gravity.TOP|Gravity.RIGHT); detail.setMinLines(3); detail.setHint("توضیحات، تاریخ یا حس و تجربه‌ات..."); page.addView(detail);
        addButton(page,"ثبت در دفتر من",()->{
            String t=title.getText().toString().trim(), d=detail.getText().toString().trim();
            if(t.isEmpty()){toast("عنوان را وارد کن.");return;}
            String line=date(System.currentTimeMillis())+" | "+t+(d.isEmpty()?"":" | "+d);
            String all=p.getString("fulfillment_log",""); p.edit().putString("fulfillment_log",all.isEmpty()?line:all+"\n"+line).apply();
            toast("دستاورد ثبت شد.");showPage("دستاوردها");
        });
        page.addView(label("سوابق ثبت‌شده",18,GREEN,true));
        String all=p.getString("fulfillment_log","");
        if(all.isEmpty()) page.addView(label("هنوز موردی ثبت نشده است.",13,INK,false));
        else {String[] rows=all.split("\n"); for(int i=rows.length-1;i>=0;i--)page.addView(label("• "+rows[i],13,INK,false));}
    }
    private static final String[] MONO_NAMES={
        "شروع", "خیابان بهار", "صندوق شانس", "خیابان آزادی", "مالیات", "ایستگاه", "بلوار ولیعصر", "فرصت", "خیابان حافظ", "پارک", "شرکت انرژی", "خیابان فردوسی", "بازار بورس", "خیابان انقلاب", "هتل", "فرودگاه", "خیابان سعدی", "صندوق شانس", "مرکز خرید", "خیابان ملت"
    };
    private static final long[] MONO_PRICES={0,18000000,0,22000000,12000000,35000000,26000000,0,28000000,0,42000000,30000000,50000000,32000000,0,60000000,34000000,0,48000000,36000000};
    private int monoPosition(){return p.getInt("mono_position",0);}
    private boolean monoOwned(int i){return p.getInt("mono_owner_"+i, p.getBoolean("mono_owned_"+i,false)?1:0)==1;}
    private boolean monoAiOwned(int i){return p.getInt("mono_owner_"+i,0)==2;}
    private boolean monoGameOver(){return p.getBoolean("mono_game_over",false);}
    private void monoLog(String message){String old=p.getString("mono_history","");String line=date(System.currentTimeMillis())+" | "+message;String next=line+(old.isEmpty()?"":"\n"+old);String[] rows=next.split("\n");StringBuilder b=new StringBuilder();for(int i=0;i<Math.min(rows.length,30);i++){if(i>0)b.append('\n');b.append(rows[i]);}p.edit().putString("mono_history",b.toString()).apply();}
    private void monoBankrupt(String who){p.edit().putBoolean("mono_game_over",true).putString("mono_last","پایان بازی: "+who+" ورشکست شد.").apply();monoLog("پایان بازی؛ "+who+" ورشکست شد");}
    private void monoCpuTurn(){
        if(monoGameOver())return;
        int old=p.getInt("mono_ai_position",0),dice=1+new Random().nextInt(6),next=(old+dice)%MONO_NAMES.length;
        long cash=p.getLong("mono_ai_cash",150000000L);String event="حریف هوشمند به "+MONO_NAMES[next]+" رسید";
        if(old+dice>=MONO_NAMES.length){cash=safeAdd(cash,30000000L);event+=" و پاداش شروع گرفت";}
        if(monoOwned(next)){long rent=MONO_PRICES[next]/5+p.getInt("mono_upgrade_"+next,0)*5000000L;long player=p.getLong("mono_cash",150000000L);if(cash<rent){monoBankrupt("حریف هوشمند");return;}cash-=rent;player=safeAdd(player,rent);p.edit().putLong("mono_cash",player).apply();event+="؛ به شما "+money(rent)+" اجاره پرداخت کرد";}
        else if(monoAiOwned(next)){event+="؛ روی ملک خودش قرار گرفت و اجاره‌ای پرداخت نکرد";}
        else if(MONO_PRICES[next]>0 && next!=4 && cash>=MONO_PRICES[next] && new Random().nextInt(100)<65){cash-=MONO_PRICES[next];p.edit().putInt("mono_owner_"+next,2).putInt("mono_ai_assets",p.getInt("mono_ai_assets",0)+1).apply();event+="؛ ملک را خرید";}
        else if(next==4){cash=Math.max(0,cash-12000000L);event+="؛ مالیات پرداخت کرد";}
        p.edit().putInt("mono_ai_position",next).putLong("mono_ai_cash",cash).putString("mono_last",event).apply();monoLog(event);
    }
    private void monopoly(){
        page.addView(label("مونوپولی فراوانی | شهر سرمایه‌گذاری",22,GREEN,true));
        page.addView(label("تاس بریز، در شهر حرکت کن، ملک بخر، اجاره بگیر و دارایی‌هایت را توسعه بده. تمام مبالغ مجازی‌اند.",13,INK,false));
        long cash=p.getLong("mono_cash",150000000L);
        int pos=monoPosition();
        page.addView(label("سرمایه شما: "+money(cash)+" | موقعیت: "+(pos+1)+" از ۲۰",17,GREEN,true));
        page.addView(label("حریف هوشمند: "+money(p.getLong("mono_ai_cash",150000000L))+" | موقعیت: "+(p.getInt("mono_ai_position",0)+1)+" از ۲۰",14,GOLD,true));
        if(monoGameOver()) page.addView(label("⛔ بازی پایان یافته است؛ برای شروع دوباره بازی را بازنشانی کنید.",15,Color.RED,true));
        android.widget.GridLayout board=new android.widget.GridLayout(this); board.setColumnCount(5); board.setRowCount(5);
        board.setUseDefaultMargins(true);
        int[] cells={0,1,2,3,4,9,14,19,24,23,22,21,20,15,10,5,6,7,8,13};
        for(int i=0;i<25;i++){
            int tile=-1; for(int j=0;j<cells.length;j++)if(cells[j]==i){tile=j;break;}
            TextView t=new TextView(this); t.setGravity(Gravity.CENTER); t.setTextSize(10); t.setPadding(3,5,3,5);
            android.widget.GridLayout.LayoutParams lp=new android.widget.GridLayout.LayoutParams(); lp.width=0;lp.height=dp(64);lp.columnSpec=android.widget.GridLayout.spec(i%5,1,1f);lp.rowSpec=android.widget.GridLayout.spec(i/5,1,1f); t.setLayoutParams(lp);
            if(tile>=0){String mark=tile==pos?"\n📍 شما":tile==p.getInt("mono_ai_position",0)?"\n🤖 حریف":monoOwned(tile)?"\n✓ شما":monoAiOwned(tile)?"\n🤖 مالک حریف":"\n"+money(MONO_PRICES[tile]);t.setText(MONO_NAMES[tile]+mark);t.setBackgroundColor(tile==pos?GOLD:monoOwned(tile)?Color.rgb(205,226,207):monoAiOwned(tile)?Color.rgb(220,205,230):Color.rgb(232,228,214));t.setTextColor(INK);}else{t.setBackgroundColor(Color.rgb(13,67,57));}
            board.addView(t);
        }
        page.addView(board);
        TextView center=label("شهر فراوانی\n\n🏦 بانک مرکزی\n\nدارایی ملکی: "+p.getInt("mono_assets",0)+"\nخانه و هتل: "+p.getInt("mono_upgrades",0),15,GOLD,true);center.setGravity(Gravity.CENTER);page.addView(center);
        if(!monoGameOver()) addButton(page,"🎲 پرتاب تاس و حرکت مهره",()->monoRoll());
        int landed=pos;
        if(!monoGameOver() && landed>0 && MONO_PRICES[landed]>0 && !monoOwned(landed) && !monoAiOwned(landed)) addButton(page,"خرید "+MONO_NAMES[landed]+" به مبلغ "+money(MONO_PRICES[landed]),()->monoBuy(landed));
        if(!monoGameOver() && landed>0 && monoOwned(landed)) addButton(page,"ساخت خانه / ارتقای ملک (۱۵ میلیون)",()->monoUpgrade(landed));
        addButton(page,"فهرست املاک و درآمد اجاره",()->monoPortfolio());
        if(!monoGameOver()) addButton(page,"سرمایه‌گذاری در بورس",()->monoInvest());
        addButton(page,"گزارش رویدادهای بازی",()->monoHistory());
        String last=p.getString("mono_last","");if(!last.isEmpty())page.addView(label("آخرین رویداد: "+last,13,GOLD,true));
        addButton(page,"شروع دوباره بازی",()->new AlertDialog.Builder(this).setTitle("شروع دوباره مونوپولی؟").setMessage("تمام پول و املاک این بازی مجازی پاک می‌شوند.").setPositiveButton("شروع مجدد",(d,w)->{SharedPreferences.Editor e=p.edit().putLong("mono_cash",150000000L).putInt("mono_assets",0).putInt("mono_position",0).putInt("mono_upgrades",0).putLong("mono_ai_cash",150000000L).putInt("mono_ai_position",0).putInt("mono_ai_assets",0).putBoolean("mono_game_over",false).putString("mono_history","").remove("mono_last");for(int i=0;i<MONO_NAMES.length;i++){e.remove("mono_owned_"+i);e.remove("mono_owner_"+i);e.remove("mono_upgrade_"+i);}e.apply();showPage("مونوپولی");}).setNegativeButton("انصراف",null).show());
    }
    private int dp(int v){return (int)(v*getResources().getDisplayMetrics().density+0.5f);}
    private void monoRoll(){
        if(monoGameOver())return;
        int dice=1+new Random().nextInt(6),old=monoPosition(),next=(old+dice)%MONO_NAMES.length;long cash=p.getLong("mono_cash",150000000L);String event="حرکت به "+MONO_NAMES[next];
        if(old+dice>=MONO_NAMES.length){cash=safeAdd(cash,30000000L);event+="؛ عبور از شروع و دریافت پاداش ۳۰ میلیون";}
        if(monoAiOwned(next)){long rent=MONO_PRICES[next]/5; if(cash<rent){monoBankrupt("شما");showPage("مونوپولی");return;} cash-=rent;p.edit().putLong("mono_ai_cash",safeAdd(p.getLong("mono_ai_cash",150000000L),rent)).apply();event+="؛ پرداخت اجاره به حریف "+money(rent);}
        else if(monoOwned(next)){event+="؛ روی ملک خودتان قرار گرفتید و اجاره‌ای پرداخت نمی‌کنید";}
        else if(next==4){cash=Math.max(0,cash-12000000L);event+="؛ پرداخت مالیات ۱۲ میلیون";}
        else if(next==2||next==7||next==17){long delta=(new Random().nextBoolean()?15000000L:-10000000L);cash=Math.max(0,safeAdd(cash,delta));event+="؛ کارت شانس "+(delta>0?"سود ":"هزینه ")+money(Math.abs(delta));}
        else if(next==9){cash=safeAdd(cash,10000000L);event+="؛ پاداش پارک ۱۰ میلیون";}
        p.edit().putInt("mono_position",next).putLong("mono_cash",cash).putString("mono_last","تاس "+dice+" | "+event).apply();monoLog("شما: "+event);monoCpuTurn();showPage("مونوپولی");
    }
    private void monoBuy(int i){if(monoGameOver()||i<=0||i>=MONO_NAMES.length||monoAiOwned(i)||monoOwned(i)||MONO_PRICES[i]<=0){toast("این ملک قابل خرید نیست.");return;}long cash=p.getLong("mono_cash",150000000L),price=MONO_PRICES[i];if(cash<price){toast("سرمایه کافی نیست.");return;}p.edit().putLong("mono_cash",cash-price).putBoolean("mono_owned_"+i,true).putInt("mono_owner_"+i,1).putInt("mono_assets",p.getInt("mono_assets",0)+1).putString("mono_last","خرید "+MONO_NAMES[i]+" با قیمت "+money(price)).apply();monoLog("شما ملک "+MONO_NAMES[i]+" را خریدید");showPage("مونوپولی");}
    private void monoUpgrade(int i){if(monoGameOver()||i<=0||i>=MONO_NAMES.length||!monoOwned(i)){toast("فقط ملک خودتان قابل ارتقاست.");return;}long cost=15000000L,cash=p.getLong("mono_cash",150000000L);if(cash<cost){toast("برای ساخت خانه سرمایه کافی نیست.");return;}int level=p.getInt("mono_upgrade_"+i,0);if(level>=4){toast("این ملک به حداکثر ارتقا رسیده است.");return;}p.edit().putLong("mono_cash",cash-cost).putInt("mono_upgrade_"+i,level+1).putInt("mono_upgrades",p.getInt("mono_upgrades",0)+1).putString("mono_last","ارتقای "+MONO_NAMES[i]+" به سطح "+(level+1)).apply();showPage("مونوپولی");}
    private void monoPortfolio(){page.addView(label("سبد املاک و دارایی‌ها",22,GREEN,true));boolean any=false;for(int i=1;i<MONO_NAMES.length;i++)if(monoOwned(i)){any=true;page.addView(label(MONO_NAMES[i]+" | ارزش خرید: "+money(MONO_PRICES[i])+" | سطح ساخت: "+p.getInt("mono_upgrade_"+i,0),14,INK,false));}if(!any)page.addView(label("هنوز ملکی خریداری نکرده‌اید.",14,INK,false));addButton(page,"بازگشت به تخته بازی",()->showPage("مونوپولی"));}
    private void monoInvest(){if(monoGameOver())return;long cash=p.getLong("mono_cash",150000000L),cost=30000000L;if(cash<cost){toast("حداقل ۳۰ میلیون سرمایه لازم است.");return;}int roll=new Random().nextInt(100);long result=roll<55?60000000L:roll<80?30000000L:0L;p.edit().putLong("mono_cash",cash-cost+result).putString("mono_last",result>cost?"بورس: سود "+money(result-cost):result==cost?"بورس: بدون سود و زیان":"بورس: زیان "+money(cost-result)).apply();showPage("مونوپولی");}
    private void monoHistory(){page.addView(label("گزارش رویدادهای مونوپولی",22,GREEN,true));String h=p.getString("mono_history","");if(h.isEmpty())page.addView(label("هنوز رویدادی ثبت نشده است.",14,INK,false));else for(String row:h.split("\\n"))page.addView(label("• "+row,13,INK,false));addButton(page,"بازگشت به بازی",()->showPage("مونوپولی"));}
    // -------------------------------------------------------------------------------

    private void wallet() {
        page.addView(label("کیف پول آزمایشی",23,GREEN,true));
        page.addView(label("موجودی فعلی: "+money(balance()),20,GREEN,true));
        page.addView(label("مبلغ روزانه: "+money(amount()),16,INK,false));
        page.addView(label("شروع دوره: "+p.getString("period_start","—"),13,INK,false));
        page.addView(label("مجموع افزایش خودکار: "+money(p.getLong("lifetime_credits",0)),14,GOLD,true));
        addButton(page,"تغییر مبلغ روزانه",this::editDaily);
        addButton(page,"اصلاح موجودی آزمایشی",this::editBalance);
        addButton(page,"شروع یک دوره جدید",this::newPeriod);
        addButton(page,"ورود به بازی فراوانی ۱۰۰ روزه",()->showPage("بازی"));
        page.addView(label("این کیف پول پول واقعی، حساب بانکی یا موجودی قابل برداشت نیست.",12,Color.RED,true));
    }
    private void editDaily() {
        EditText e=field("مبلغ جدید به تومان",true); e.setText(String.valueOf(amount()));
        new AlertDialog.Builder(this).setTitle("مبلغ روزانه").setMessage("روزهای سپری‌شده با نرخ قبلی محاسبه می‌شوند؛ نرخ جدید از امروز اعمال می‌شود.")
          .setView(e).setPositiveButton("ذخیره",(d,w)->{
            try { long v=Long.parseLong(e.getText().toString().trim()); if(v<0)throw new Exception();
                applyDailyCredits();
                p.edit().putLong("daily_amount",v).apply(); showPage(currentPage);
            } catch(Exception ex){ toast("مبلغ معتبر وارد کنید.");}
          }).setNegativeButton("انصراف",null).show();
    }
    private void editBalance() {
        EditText e=field("موجودی جدید به تومان",true); e.setText(String.valueOf(balance()));
        new AlertDialog.Builder(this).setTitle("اصلاح موجودی").setView(e).setPositiveButton("ذخیره",(d,w)->{
            try{long v=Long.parseLong(e.getText().toString().trim()); if(v<0)throw new Exception(); p.edit().putLong("balance",v).apply(); showPage("کیف پول");}
            catch(Exception ex){toast("عدد معتبر وارد کنید.");}
        }).setNegativeButton("انصراف",null).show();
    }
    private void newPeriod() {
        EditText e=field("مبلغ روزانه دوره جدید",true); e.setText(String.valueOf(amount()));
        new AlertDialog.Builder(this).setTitle("شروع دوره جدید").setView(e).setPositiveButton("شروع",(d,w)->{
            try{long v=Long.parseLong(e.getText().toString().trim()); if(v<0)throw new Exception();
                String now=date(System.currentTimeMillis());
                p.edit().putLong("daily_amount",v).putString("last_credit_date",now).putString("period_start",now).apply();
                showPage("خانه");
            }catch(Exception ex){toast("مبلغ معتبر وارد کنید.");}
        }).setNegativeButton("انصراف",null).show();
    }
    private void course() {
        page.addView(label("برنامه رشد شخصی",23,GREEN,true));
        int duration=p.getInt("course_days",100);
        String start=p.getString("course_start",date(System.currentTimeMillis()));
        long elapsed=Math.max(0,TimeUnit.MILLISECONDS.toDays(parseDate(date(System.currentTimeMillis()))-parseDate(start)));
        int day=(int)Math.min(duration,elapsed+1);
        int done=p.getInt("completed_days",0);
        page.addView(label("دوره انتخابی: "+duration+" روز",17,INK,true));
        page.addView(label("روز فعلی دوره: "+day+" از "+duration,16,GOLD,true));
        page.addView(label("روزهای تمرین تکمیل‌شده: "+done,15,INK,false));
        page.addView(label("امتیاز شما: "+p.getInt("points",0),18,GREEN,true));
        addButton(page,"انتخاب دوره ۳۰ روزه",()->setCourse(30));
        addButton(page,"انتخاب دوره ۶۰ روزه",()->setCourse(60));
        addButton(page,"انتخاب دوره ۹۰ روزه",()->setCourse(90));
        addButton(page,"انتخاب دوره ۱۰۰ روزه",()->setCourse(100));
        addButton(page,"ثبت انجام تمرین امروز (+۱۰ امتیاز)",()->{
            String key="done_"+date(System.currentTimeMillis());
            if(p.getBoolean(key,false)){toast("تمرین امروز قبلاً ثبت شده است.");return;}
            int points=p.getInt("points",0)+10;
            p.edit().putBoolean(key,true).putInt("completed_days",done+1).putInt("points",points).apply();
            toast("آفرین! ۱۰ امتیاز به شما اضافه شد."); showPage("دوره");
        });
        page.addView(label("نشان‌ها: "+badgeText(p.getInt("points",0)),15,GOLD,true));
        page.addView(label("با انتخاب دوره جدید، شمارش روزها و تمرین‌ها از ابتدا شروع می‌شود؛ کیف پول پاک نمی‌شود.",12,Color.GRAY,false));
    }
    private void setCourse(int days) {
        new AlertDialog.Builder(this).setTitle("شروع دوره "+days+" روزه؟")
            .setMessage("پیشرفت دوره قبلی پاک می‌شود؛ موجودی کیف پول حفظ خواهد شد.")
            .setPositiveButton("شروع دوره",(d,w)->{
                p.edit().putInt("course_days",days).putString("course_start",date(System.currentTimeMillis()))
                    .putInt("completed_days",0).apply(); showPage("دوره");
            }).setNegativeButton("انصراف",null).show();
    }
    private String badgeText(int pts) {
        if(pts>=300)return "نشان استاد استمرار";
        if(pts>=100)return "نشان اراده طلایی";
        if(pts>=30)return "نشان قدم‌های نخست";
        return "هنوز در مسیر کسب اولین نشان";
    }
    private void profile() {
        page.addView(label("پروفایل محلی",23,GREEN,true));
        EditText name=field("نام نمایشی",false); name.setText(p.getString("profile_name",""));
        EditText email=field("ایمیل (اختیاری)",false); email.setText(p.getString("profile_email",""));
        EditText phone=field("شماره تلفن (اختیاری)",true); phone.setText(p.getString("profile_phone",""));
        page.addView(name);page.addView(email);page.addView(phone);
        addButton(page,"ذخیره پروفایل",()->{
            p.edit().putString("profile_name",name.getText().toString().trim())
             .putString("profile_email",email.getText().toString().trim())
             .putString("profile_phone",phone.getText().toString().trim()).apply();
            toast("پروفایل روی همین گوشی ذخیره شد.");
        });
        page.addView(label("این بخش هنوز ورود واقعی یا تأیید ایمیل و شماره تلفن ندارد.",12,Color.GRAY,false));
    }
    private void settings() {
        page.addView(label("تنظیمات برنامه",23,GREEN,true));
        page.addView(label("اطلاعات برنامه فعلاً به‌صورت محلی روی همین دستگاه ذخیره می‌شود.",14,INK,false));
        addButton(page,"ورود به پنل مدیریت",this::openAdmin);
        addButton(page,"راه‌اندازی اولیه حساب مدیر",this::showAdminBootstrap);
        addButton(page,"مدیریت کاربران",()->{ if(isAdmin()) showPage("کاربران"); else openAdmin(); });
        addButton(page,"تنظیم نشانی سرور امن",()->configureServer());
        addButton(page,"ورود یا ثبت‌نام آنلاین",this::showAuthGate);
        addButton(page,"خروج از حساب آنلاین",()->{p.edit().remove("auth_token").putBoolean("offline_mode",true).apply();showAuthGate();});
        addButton(page,"ساخت فایل پشتیبان",this::exportBackup);
        addButton(page,"نمایش راهنمای پشتیبان‌گیری",()->new AlertDialog.Builder(this)
            .setTitle("پشتیبان‌گیری").setMessage("فایل پشتیبان را در محل امنی نگه دارید. برای انتقال اطلاعات به گوشی دیگر، قابلیت بازیابی فایل در نسخه بعدی اضافه می‌شود.")
            .setPositiveButton("متوجه شدم",null).show());
        addButton(page,"بازنشانی تنظیمات دوره (بدون پاک‌کردن کیف پول)",()->new AlertDialog.Builder(this)
            .setTitle("بازنشانی دوره").setMessage("پیشرفت دوره و امتیازها از ابتدا شروع می‌شوند. موجودی کیف پول و کتاب‌ها حفظ می‌شوند.")
            .setPositiveButton("بازنشانی",(d,w)->{p.edit().putInt("completed_days",0).putInt("points",0)
                .putString("course_start",date(System.currentTimeMillis())).apply();showPage("تنظیمات");})
            .setNegativeButton("انصراف",null).show());
    }
    private void showAdminBootstrap(){
        LinearLayout box=vertical();
        EditText setup=field("کلید راه‌اندازی مدیر (از تنظیمات سرور)",false);
        EditText server=field("نشانی HTTPS سرور",false); server.setText(p.getString("server_url",""));
        EditText email=field("ایمیل مدیر",false);
        EditText name=field("نام نمایشی مدیر",false);
        EditText pass=field("رمز اختصاصی مدیر (حداقل ۸ نویسه)",false);
        pass.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        box.addView(label("این مرحله فقط برای ساخت نخستین مدیر سرور است. کلید راه‌اندازی را مدیر زیرساخت باید در متغیر ADMIN_BOOTSTRAP_KEY سرور تنظیم کند؛ آن را داخل برنامه یا فایل عمومی قرار ندهید.",13,GOLD,true));
        box.addView(server);box.addView(email);box.addView(name);box.addView(pass);box.addView(setup);
        new AlertDialog.Builder(this).setTitle("ساخت حساب مدیر اصلی").setView(box)
            .setPositiveButton("ایجاد حساب مدیر",(d,w)->{
                String base=server.getText().toString().trim().replaceAll("/+$","");
                if(!base.startsWith("https://")||email.getText().toString().trim().isEmpty()||pass.getText().length()<8||setup.getText().length()<16){toast("سرور HTTPS، ایمیل، رمز ۸ نویسه‌ای و کلید راه‌اندازی معتبر لازم است.");return;}
                try{
                    JSONObject body=new JSONObject();body.put("setupKey",setup.getText().toString());
                    body.put("email",email.getText().toString().trim());body.put("password",pass.getText().toString());body.put("name",name.getText().toString().trim());
                    p.edit().putString("server_url",base).apply();
                    requestJson("POST",base+"/api/admin/bootstrap",body,null,(res,err)->{
                        if(err!=null){toast("ساخت مدیر انجام نشد: "+err);return;}
                        toast("حساب مدیر ساخته شد. اکنون از بخش ورود آنلاین با ایمیل و رمز مدیر وارد شوید.");showAuthGate();
                    });
                }catch(Exception ex){toast("ساخت درخواست مدیر ناموفق بود.");}
            }).setNegativeButton("انصراف",null).show();
    }

    private void configureServer(){
        EditText e=field("https://your-domain.example",false);e.setText(p.getString("server_url",""));
        new AlertDialog.Builder(this).setTitle("نشانی سرور HTTPS").setView(e).setPositiveButton("ذخیره",(d,w)->{
            String v=e.getText().toString().trim();if(!v.isEmpty()&&!v.startsWith("https://")){toast("فقط نشانی HTTPS مجاز است.");return;}
            p.edit().putString("server_url",v.replaceAll("/+$", "")).apply();toast("نشانی سرور ذخیره شد.");
        }).setNegativeButton("انصراف",null).show();
    }
    private void exportBackup() {
        try {
            JSONObject j=new JSONObject();
            Map<String,?> all=p.getAll();
            for(String k:all.keySet()) {
                Object v=all.get(k);
                if(v instanceof String)j.put(k,(String)v);
                else if(v instanceof Integer || v instanceof Long || v instanceof Boolean)j.put(k,v);
            }
            Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE,"DonyaeFaravani-backup.json");
            startActivityForResult(i,EXPORT_BACKUP);
            pendingBackup=j.toString(2);
        } catch(Exception e){toast("ساخت پشتیبان ممکن نشد.");}
    }
    private String pendingBackup="";
    private void library() {
        page.addView(label("کتابخانه من",23,GREEN,true));
        page.addView(label("کتاب، PDF، فایل صوتی و ویدئو؛ قابل استفاده در حالت آفلاین پس از دریافت روی دستگاه.",13,INK,false));
        addButton(page,"افزودن کتاب متنی (TXT)",()->pick("text/plain",PICK_TEXT));
        addButton(page,"افزودن کتاب صوتی",()->pick("audio/*",PICK_AUDIO));
        addButton(page,"افزودن PDF، ویدئو یا کلیپ",()->pick("*/*",PICK_CONTENT));
        if(!p.getString("auth_token","").isEmpty() && isOnline()) addButton(page,"محتوای آنلاین کتابخانه",this::loadServerContent);
        showContentLibrary();
        String title=p.getString("book_name","");
        if(!title.isEmpty()) page.addView(label("آخرین فایل: "+title,15,GREEN,true));
        String content=p.getString("book_content","");
        if(!content.isEmpty()) addButton(page,"نمایش متن کتاب",()->new AlertDialog.Builder(this).setTitle(title).setMessage(content).setPositiveButton("بستن",null).show());
        if(audioUri!=null) addButton(page,"پخش / توقف صوت",this::toggleAudio);
        else if(p.getString("audio_uri","").length()>0) addButton(page,"انتخاب دوباره فایل صوتی",()->pick("audio/*",PICK_AUDIO));
    }
    private void pick(String mime,int code) {
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType(mime);
        startActivityForResult(i,code);
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request==DOWNLOAD_CONTENT) {
            if(result!=RESULT_OK || data==null || data.getData()==null) return;
            Uri destination=data.getData();
            downloadServerContentTo(destination);
            return;
        }
        if(result!=RESULT_OK||data==null||data.getData()==null)return;
        Uri uri=data.getData();
        if(request==EXPORT_BACKUP) {
            try(java.io.OutputStream out=getContentResolver().openOutputStream(uri)) {
                if(out==null) throw new IOException("Cannot open backup destination");
                out.write(pendingBackup.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                toast("فایل پشتیبان ذخیره شد.");
            } catch(Exception e){toast("ذخیره فایل پشتیبان ناموفق بود.");}
            return;
        }
        try{getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(Exception ignored){}
        String name="فایل";
        try(Cursor c=getContentResolver().query(uri,null,null,null,null)){
            if(c!=null&&c.moveToFirst()){int ix=c.getColumnIndex(OpenableColumns.DISPLAY_NAME);if(ix>=0)name=c.getString(ix);}
        }catch(Exception ignored){}
        String mime=getContentResolver().getType(uri);
        if(mime==null)mime="application/octet-stream";
        p.edit().putString("book_name",name).apply();
        if(request==PICK_TEXT){
            try(java.io.InputStream in=getContentResolver().openInputStream(uri)){
                if(in==null)throw new IOException("Cannot open text file");
                java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream(); byte[] buf=new byte[4096]; int n;
                while((n=in.read(buf))>0){if(out.size()+n>1000000)break;out.write(buf,0,n);}
                p.edit().putString("book_content",new String(out.toByteArray(),java.nio.charset.StandardCharsets.UTF_8)).apply();
                addLocalContentEntry(uri,name,mime);
            }catch(Exception e){toast("خواندن فایل متنی ممکن نشد.");}
        }else if(request==PICK_AUDIO){
            audioUri=uri;
            if(media!=null){media.release();media=null;}
            p.edit().putString("audio_uri",uri.toString()).apply();
            addLocalContentEntry(uri,name,mime);
        }else if(request==PICK_CONTENT){
            try {
                addLocalContentEntry(uri,name,mime);
                if(isAdmin() && !p.getBoolean("offline_mode",false) && isOnline()) uploadContentToServer(uri,name,mime);
                else toast("فایل روی همین دستگاه ذخیره شد؛ برای انتشار آنلاین با حساب مدیر وارد شوید.");
            } catch(Exception ex){toast("ثبت فایل انجام نشد.");}
        }
        showPage("کتابخانه");
    }
    private void addLocalContentEntry(Uri uri,String name,String mime) {
        try {
            JSONArray arr=new JSONArray(p.getString("content_items","[]"));
            JSONObject obj=new JSONObject();
            obj.put("id",UUID.randomUUID().toString());
            obj.put("name",name);
            obj.put("uri",uri.toString());
            obj.put("type",mime==null?"application/octet-stream":mime);
            obj.put("added_at",System.currentTimeMillis());
            arr.put(obj);
            p.edit().putString("content_items",arr.toString()).apply();
        } catch(Exception e) { toast("ثبت فایل در کتابخانه محلی انجام نشد."); }
    }
    private void uploadContentToServer(Uri uri,String name,String mime){
        network.execute(()->{
            String boundary="DF"+UUID.randomUUID().toString().replace("-",""); HttpURLConnection c=null;
            try{
                c=(HttpURLConnection)new URL(p.getString("server_url","")+"/api/admin/content").openConnection();
                c.setRequestMethod("POST");c.setDoOutput(true);c.setConnectTimeout(15000);c.setReadTimeout(120000);
                c.setChunkedStreamingMode(8192);
                c.setRequestProperty("Authorization","Bearer "+p.getString("auth_token",""));
                c.setRequestProperty("Content-Type","multipart/form-data; boundary="+boundary);
                try(OutputStream out=c.getOutputStream();InputStream in=getContentResolver().openInputStream(uri)){
                    if(in==null)throw new IOException("Cannot open selected content");
                    String category=contentCategory(mime);
                    String meta="--"+boundary+"\r\nContent-Disposition: form-data; name=\"category\"\r\n\r\n"+category+"\r\n";
                    out.write(meta.getBytes(StandardCharsets.UTF_8));
                    String safeName=name.replace("\"","_").replace("\r","_").replace("\n","_");
                    String head="--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\""+safeName+"\"\r\nContent-Type: "+(mime==null?"application/octet-stream":mime)+"\r\n\r\n";
                    out.write(head.getBytes(StandardCharsets.UTF_8));
                    byte[] buf=new byte[8192];int n;while((n=in.read(buf))>0)out.write(buf,0,n);
                    out.write(("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8));
                }
                int code=c.getResponseCode();runOnUiThread(()->toast(code>=200&&code<300?"فایل در سرور امن ثبت شد.":"بارگذاری سرور ناموفق بود؛ نسخه محلی حفظ شد."));
            }catch(Exception e){runOnUiThread(()->toast("ارتباط با سرور برقرار نشد؛ فایل محلی باقی ماند."));}finally{if(c!=null)c.disconnect();}
        });
    }
    private void toggleAudio() {
        try {
            if(media!=null&&media.isPlaying()){media.pause();return;}
            if(media==null){String u=p.getString("audio_uri",""); audioUri=Uri.parse(u); media=new MediaPlayer();media.setDataSource(this,audioUri);media.prepare();}
            media.start();
        }catch(Exception e){toast("پخش فایل ممکن نشد؛ دوباره فایل را انتخاب کنید.");}
    }
    private void goals() {
        page.addView(label("اهداف و پس‌انداز",23,GREEN,true));
        String name=p.getString("goal_name","هنوز هدفی ثبت نشده"); long target=p.getLong("goal_target",0);
        page.addView(label(name,18,GREEN,true));
        if(target>0){page.addView(label("مبلغ هدف: "+money(target),15,INK,false));
            page.addView(label("پیشرفت بر اساس کیف پول: "+Math.min(100,(int)(balance()*100.0/target))+"٪",16,GOLD,true));}
        addButton(page,"تعریف / ویرایش هدف",()->{
            LinearLayout box=vertical(); EditText n=field("نام هدف",false); EditText a=field("مبلغ هدف به تومان",true);
            n.setText(p.getString("goal_name",""));a.setText(target==0?"":String.valueOf(target));box.addView(n);box.addView(a);
            new AlertDialog.Builder(this).setTitle("هدف پس‌انداز").setView(box).setPositiveButton("ذخیره",(d,w)->{
                try{long v=Long.parseLong(a.getText().toString().trim());if(v<=0)throw new Exception();
                    p.edit().putString("goal_name",n.getText().toString()).putLong("goal_target",v).apply();showPage("اهداف");}
                catch(Exception e){toast("مبلغ هدف معتبر وارد کنید.");}
            }).setNegativeButton("انصراف",null).show();
        });
    }
    private void journal() {
        page.addView(label("دفتر روزانه و شکرگزاری",22,GREEN,true));
        String key="journal_"+date(System.currentTimeMillis());
        EditText e=new EditText(this);e.setGravity(Gravity.TOP|Gravity.RIGHT);e.setMinLines(6);e.setHint("امروز بابت چه چیزهایی سپاسگزار هستید؟");
        e.setText(p.getString(key,""));page.addView(e);
        addButton(page,"ذخیره یادداشت",()->{p.edit().putString(key,e.getText().toString()).apply();toast("یادداشت ذخیره شد.");});
    }
    private void reports() {
        page.addView(label("گزارش و پیشرفت",23,GREEN,true));
        int duration=p.getInt("course_days",100), done=p.getInt("completed_days",0), points=p.getInt("points",0);
        page.addView(label("موجودی کیف پول آزمایشی: "+money(balance()),18,GREEN,true));
        page.addView(label("افزایش روزانه: "+money(amount()),15,INK,false));
        page.addView(label("مجموع افزایش خودکار ثبت‌شده: "+money(p.getLong("lifetime_credits",0)),15,INK,false));
        page.addView(label("تمرین‌های تکمیل‌شده: "+done,16,INK,false));
        page.addView(label("امتیاز: "+points+" | "+badgeText(points),16,GOLD,true));
        int percent=Math.min(100,(int)(done*100.0/Math.max(1,duration)));
        page.addView(label("پیشرفت دوره: "+percent+"٪",17,GREEN,true));
        ProgressBar bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);bar.setProgress(percent);page.addView(bar,new LinearLayout.LayoutParams(-1,24));
        page.addView(label("شروع دوره: "+p.getString("course_start","—"),13,INK,false));
        page.addView(label("داده‌ها فقط از اطلاعات ذخیره‌شده روی همین گوشی ساخته شده‌اند.",12,Color.GRAY,false));
    }

    // --------- قابلیت‌های پیشرفته محلی و آماده اتصال به سرور ---------
    private boolean isOnline() {
        try {
            ConnectivityManager cm=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
            Network n=cm.getActiveNetwork(); if(n==null)return false;
            NetworkCapabilities c=cm.getNetworkCapabilities(n);
            return c!=null&&c.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch(Exception e){return false;}
    }
    private void showAdvancedMenu(android.view.View anchor) {
        PopupMenu m=new PopupMenu(this,anchor);
        String[] items={"خانه","کیف پول","بازی","مونوپولی","شکرگزاری","دستاوردها","کتابخانه","اهداف","یادداشت","دوره","گزارش","دستیار","کاربران","تنظیمات"};
        for(String x:items)m.getMenu().add(x);
        m.setOnMenuItemClickListener(item->{String x=item.getTitle().toString(); if(x.equals("کاربران")&&!isAdmin()){openAdmin();return true;} showPage(x);return true;}); m.show();
    }
    private boolean isAdmin(){return !p.getString("auth_token", "").isEmpty() && p.getString("active_role","user").equals("admin");}
    private void openAdmin(){
        if(!isAdmin()){toast("این بخش فقط برای حساب مدیرِ تأییدشده توسط سرور مجاز است.");return;}
        showPage("مدیریت");
    }
    private void adminDashboard(){
        page.addView(label("پنل مدیریت محتوا",24,GREEN,true));
        page.addView(label("پنل آنلاین؛ دسترسی بر اساس نقش مدیر سرور",13,GOLD,true));
        addButton(page,"افزودن کتاب، PDF، صوت یا ویدئو",()->pick("*/*",PICK_CONTENT));
        addButton(page,"مدیریت کاربران",()->showPage("کاربران"));
        addButton(page,"مشاهده کتابخانه محتوا",()->showPage("کتابخانه"));
        addButton(page,"مشاهده محتوای منتشرشده روی سرور",this::loadServerContent);
        addButton(page,"خروج از حساب مدیر",()->{p.edit().remove("auth_token").putString("active_role","offline").putString("active_user","کاربر آفلاین").putBoolean("offline_mode",true).apply();showAuthGate();});
        page.addView(label("فایل‌هایی که مدیر با اتصال آنلاین اضافه می‌کند در سرور ذخیره و برای کاربران واردشده قابل مشاهده می‌شوند. نسخه محلی نیز روی گوشی باقی می‌ماند.",13,INK,false));
    }
    private void usersPage(){
        page.addView(label("مدیریت کاربران آنلاین",23,GREEN,true));
        if(!isAdmin()){page.addView(label("فقط مدیر تأییدشده سرور اجازه مشاهده کاربران را دارد.",14,Color.RED,true));return;}
        page.addView(label("فهرست حساب‌های ثبت‌شده در سرور",13,INK,false));
        addButton(page,"به‌روزرسانی فهرست کاربران",()->loadServerUsers());
        loadServerUsers();
    }
    private void loadServerUsers(){
        requestJson("GET",p.getString("server_url","")+"/api/admin/users",null,p.getString("auth_token",""),(res,err)->{
            if(err!=null){toast("دریافت کاربران ناموفق بود: "+err);return;}
            try{JSONArray a=res.getJSONArray("data");StringBuilder b=new StringBuilder();
                for(int i=0;i<a.length();i++){JSONObject u=a.getJSONObject(i);b.append(u.optString("display_name")).append(" — ").append(u.optString("email")).append(" ( ").append(u.optString("role")).append(" )\n");}
                new AlertDialog.Builder(this).setTitle("کاربران سرور: "+a.length()).setMessage(b.length()==0?"هنوز کاربری ثبت نشده است.":b.toString()).setPositiveButton("بستن",null).show();
            }catch(Exception e){toast("پاسخ فهرست کاربران نامعتبر است.");}
        });
    }
    private void loginLocalUser(){
        LinearLayout box=vertical(); EditText u=field("نام کاربری",false); EditText pw=field("رمز",true);box.addView(u);box.addView(pw);
        new AlertDialog.Builder(this).setTitle("ورود کاربر محلی").setView(box).setPositiveButton("ورود",(d,w)->{
            try{JSONArray a=new JSONArray(p.getString("local_users","[]"));for(int i=0;i<a.length();i++){JSONObject o=a.getJSONObject(i);
                if(o.optString("name").equals(u.getText().toString().trim())&&o.optString("password").equals(pw.getText().toString())){
                    p.edit().putString("active_role","user").putString("active_user",o.optString("name")).apply();showPage("خانه");return;
                }}toast("نام کاربری یا رمز اشتباه است.");
            }catch(Exception e){toast("ورود انجام نشد.");}
        }).setNegativeButton("انصراف",null).show();
    }
    private String contentCategory(String mime){
        String value=mime==null?"":mime.toLowerCase(Locale.ROOT);
        if(value.startsWith("audio/"))return "audio";
        if(value.startsWith("video/"))return "video";
        if(value.startsWith("image/"))return "image";
        if(value.equals("text/plain")||value.equals("application/epub+zip"))return "book";
        if(value.equals("application/pdf")||value.contains("msword")||value.contains("wordprocessingml"))return "document";
        return "other";
    }
    private String categoryLabel(String category){
        switch(category){case "book":return "کتاب";case "audio":return "صوتی";case "video":return "ویدئو";case "document":return "سند";case "image":return "تصویر";default:return "سایر";}
    }
    private String readableSize(long bytes){
        if(bytes<1024)return bytes+" بایت";
        if(bytes<1024*1024)return String.format(Locale.US,"%.1f KB",bytes/1024.0);
        return String.format(Locale.US,"%.1f MB",bytes/(1024.0*1024.0));
    }
    private void removeLocalContentItem(int index){
        try{
            JSONArray a=new JSONArray(p.getString("content_items","[]"));
            if(index<0||index>=a.length())return;
            a.remove(index);
            p.edit().putString("content_items",a.toString()).apply();
            toast("فایل از فهرست محلی حذف شد؛ فایل اصلی در حافظه دستگاه باقی می‌ماند.");
            showPage("کتابخانه");
        }catch(Exception e){toast("حذف از فهرست محلی انجام نشد.");}
    }
    private void showContentLibrary(){
        try{
            JSONArray a=new JSONArray(p.getString("content_items","[]"));
            if(a.length()==0){page.addView(label("هنوز فایلی به کتابخانه محلی اضافه نشده است.",13,INK,false));return;}
            page.addView(label("فایل‌های ذخیره‌شده روی این دستگاه",17,GREEN,true));
            for(int i=0;i<a.length();i++){
                JSONObject o=a.getJSONObject(i);
                final int index=i;
                final String uri=o.optString("uri"), name=o.optString("name","فایل"), type=o.optString("type","application/octet-stream");
                addButton(page,"باز کردن: "+name,()->{
                    try{Intent v=new Intent(Intent.ACTION_VIEW);v.setDataAndType(Uri.parse(uri),type);v.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivity(v);}
                    catch(Exception e){toast("برنامه‌ای برای بازکردن این فایل پیدا نشد.");}
                });
                addButton(page,"حذف از فهرست: "+name,()->new AlertDialog.Builder(this)
                    .setTitle("حذف از کتابخانه محلی؟")
                    .setMessage("فقط پیوند فایل از فهرست برنامه حذف می‌شود؛ فایل اصلی و نسخه سرور پاک نمی‌شوند.")
                    .setPositiveButton("حذف",(d,w)->removeLocalContentItem(index))
                    .setNegativeButton("انصراف",null).show());
            }
        }catch(Exception e){page.addView(label("فهرست فایل‌های محلی قابل خواندن نیست.",13,Color.RED,false));}
    }
    private void loadServerContent(){
        if(p.getString("auth_token","").isEmpty()){toast("برای مشاهده محتوای آنلاین وارد شوید.");return;}
        final LinearLayout targetPage=page;
        requestJson("GET",p.getString("server_url","")+"/api/content",null,p.getString("auth_token",""),(res,err)->{
            if(err!=null){toast("دریافت کتابخانه آنلاین ناموفق بود: "+err);return;}
            if(page!=targetPage)return;
            try{
                JSONArray a=res.getJSONArray("data");
                if(serverContentPanel!=null&&serverContentPanel.getParent()==targetPage)targetPage.removeView(serverContentPanel);
                serverContentPanel=vertical();
                serverContentPanel.addView(label("کتابخانه آنلاین ("+a.length()+" فایل)",18,GREEN,true));
                if(a.length()==0)serverContentPanel.addView(label("هنوز محتوایی منتشر نشده است.",13,INK,false));
                for(int i=0;i<a.length();i++){
                    JSONObject o=a.getJSONObject(i);
                    String id=o.optString("id"), name=o.optString("original_name","فایل");
                    String mime=o.optString("mime_type","application/octet-stream");
                    String category=o.optString("category","other");
                    long size=o.optLong("size_bytes",0);
                    String description=o.optString("description","");
                    serverContentPanel.addView(label(categoryLabel(category)+" | "+name,15,GREEN,true));
                    serverContentPanel.addView(label(mime+" | "+readableSize(size),12,INK,false));
                    if(!description.isEmpty())serverContentPanel.addView(label(description,13,INK,false));
                    addButton(serverContentPanel,"دانلود فایل: "+name,()->chooseServerDownload(id,name,mime));
                    if(isAdmin())addButton(serverContentPanel,"حذف از سرور: "+name,()->confirmDeleteServerContent(id,name));
                }
                targetPage.addView(serverContentPanel);
            }catch(Exception e){toast("فهرست محتوای آنلاین نامعتبر است.");}
        });
    }
    private void chooseServerDownload(String id,String name,String mime){
        pendingDownloadId=id;pendingDownloadName=name;pendingDownloadMime=mime;
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime==null||mime.isEmpty()?"application/octet-stream":mime);
        String safe=name.replaceAll("[\\\\/:*?\"<>|]","_");
        intent.putExtra(Intent.EXTRA_TITLE,safe.isEmpty()?"download":safe);
        try{startActivityForResult(intent,DOWNLOAD_CONTENT);}
        catch(Exception e){toast("انتخاب محل ذخیره فایل ممکن نشد.");}
    }
    private void downloadServerContentTo(Uri destination){
        final String id=pendingDownloadId;
        network.execute(()->{
            HttpURLConnection c=null;String error=null;
            try{
                String base=p.getString("server_url","").replaceAll("/+$","");
                c=(HttpURLConnection)new URL(base+"/api/content/"+java.net.URLEncoder.encode(id,"UTF-8")+"/download").openConnection();
                c.setRequestMethod("GET");c.setConnectTimeout(15000);c.setReadTimeout(120000);
                c.setRequestProperty("Authorization","Bearer "+p.getString("auth_token",""));
                int code=c.getResponseCode();
                if(code<200||code>=300){
                    String message="دانلود ناموفق بود ("+code+")";
                    try(InputStream in=c.getErrorStream()){
                        if(in!=null){ByteArrayOutputStream b=new ByteArrayOutputStream();byte[] buf=new byte[2048];int n;while((n=in.read(buf))>0)b.write(buf,0,n);message=new String(b.toByteArray(),StandardCharsets.UTF_8);}
                    }
                    throw new IOException(message);
                }
                try(InputStream in=c.getInputStream();OutputStream out=getContentResolver().openOutputStream(destination,"w")){
                    if(in==null||out==null)throw new IOException("مسیر ذخیره فایل در دسترس نیست.");
                    byte[] buf=new byte[8192];int n;long total=0;
                    while((n=in.read(buf))>0){total+=n;if(total>100L*1024L*1024L)throw new IOException("حجم فایل از سقف ۱۰۰ مگابایت بیشتر است.");out.write(buf,0,n);}
                    out.flush();
                }
            }catch(Exception e){error=e.getMessage()==null?"دانلود فایل انجام نشد.":e.getMessage();}
            finally{if(c!=null)c.disconnect();}
            final String result=error;
            runOnUiThread(()->{
                if(result==null)toast("فایل «"+pendingDownloadName+"» ذخیره شد.");
                else toast("دانلود ناموفق بود: "+result);
                pendingDownloadId="";pendingDownloadName="";pendingDownloadMime="application/octet-stream";
            });
        });
    }
    private void confirmDeleteServerContent(String id,String name){
        new AlertDialog.Builder(this).setTitle("حذف محتوای آنلاین؟")
            .setMessage("فایل «"+name+"» از سرور و فهرست آنلاین همه کاربران حذف خواهد شد.")
            .setPositiveButton("حذف",(d,w)->requestJson("DELETE",p.getString("server_url","")+"/api/admin/content/"+id,null,p.getString("auth_token",""),(res,err)->{
                if(err!=null){toast("حذف فایل انجام نشد: "+err);return;}
                toast("محتوا از سرور حذف شد.");loadServerContent();
            })).setNegativeButton("انصراف",null).show();
    }
    private void aiAssistant(){
        page.addView(label("دستیار هوش مصنوعی دنیای فراوانی",23,GREEN,true));
        TextView transcript=label(p.getString("ai_chat","سلام! پرسش خود را بنویسید.\n"),14,INK,false);transcript.setBackgroundColor(Color.WHITE);page.addView(transcript);
        EditText question=field("پیام خود را بنویسید...",false);page.addView(question);
        addButton(page,"ارسال پیام",()->{
            String q=question.getText().toString().trim();if(q.isEmpty())return;
            String old=p.getString("ai_chat","سلام! پرسش خود را بنویسید.\n");
            if(isOnline() && !p.getString("auth_token","").isEmpty() && !p.getBoolean("offline_mode",false)){
                try{JSONObject body=new JSONObject();body.put("message",q);
                    requestJson("POST",p.getString("server_url","")+"/api/ai/chat",body,p.getString("auth_token",""),(res,err)->{
                        String answer=err==null?res.optJSONObject("data").optString("answer","پاسخی دریافت نشد."):"اتصال هوش مصنوعی برقرار نشد؛ پاسخ آفلاین: "+offlineAnswer(q);
                        p.edit().putString("ai_chat",old+"\nشما: "+q+"\nدستیار: "+answer+"\n").apply();showPage("دستیار");
                    });
                }catch(Exception e){toast("ارسال پیام ممکن نشد.");} 
            }else{String answer=offlineAnswer(q);p.edit().putString("ai_chat",old+"\nشما: "+q+"\nدستیار آفلاین: "+answer+"\n").apply();showPage("دستیار");}
        });
        addButton(page,"پاک‌کردن گفت‌وگو",()->{p.edit().remove("ai_chat").apply();showPage("دستیار");});
        page.addView(label(isOnline()&&!p.getString("auth_token","").isEmpty()?"اتصال آنلاین آماده ارسال امن پیام به سرور است.":"حالت آفلاین: پاسخ‌های پایه روی دستگاه ارائه می‌شوند.",12,GOLD,true));
    }
    private String offlineAnswer(String q){
        String x=q.toLowerCase(Locale.ROOT);
        if(x.contains("هدف")||x.contains("برنامه"))return "هدفت را به یک اقدام کوچک و قابل انجام امروز تقسیم کن؛ سپس در بخش اهداف آن را ثبت و هر روز پیگیری کن.";
        if(x.contains("کتاب")||x.contains("مطالعه"))return "از کتابخانه برنامه استفاده کن و برای مطالعه روزانه یک زمان ثابت کوتاه در نظر بگیر.";
        if(x.contains("شکر")||x.contains("سپاس"))return "سه مورد مشخص از چیزهایی را که امروز بابتشان سپاسگزار هستی در دفتر روزانه بنویس.";
        if(x.contains("بازی")||x.contains("۱۰۰")||x.contains("100"))return "در بازی ۱۰۰روزه، اعتبار همان روز را کامل خرج کن؛ مانده به روز بعد منتقل نمی‌شود.";
        return "من در حالت آفلاین نسخه پایه هستم. می‌توانم درباره اهداف، کتابخانه، شکرگزاری و قوانین بازی راهنمایی اولیه بدهم. برای پاسخ‌های گسترده‌تر باید سرویس هوش مصنوعی آنلاین به سرور امن متصل شود.";
    }
    // ---------------------------------------------------------------

    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    @Override protected void onDestroy(){if(media!=null){media.release();media=null;}network.shutdownNow();super.onDestroy();}
}
