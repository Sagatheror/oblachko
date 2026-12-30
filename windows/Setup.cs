using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Windows.Forms;

internal sealed class Setup : Form {
    readonly ComboBox paths = new ComboBox();
    readonly Label state = new Label();
    readonly Button install = new Button();
    readonly Button remove = new Button();
    readonly Button rollback = new Button();
    readonly byte[] package;
    readonly Version version;
    readonly string beta;
    bool restore;
    readonly string fresh = Path.Combine(Updater.Home,"extension");
    const string TitleText = "Облачко • Установка и обновление";
    [STAThread]
    static void Main(string[] args) {
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        if(args.Length>0) {
            if(args[0].StartsWith("chrome-extension://",StringComparison.Ordinal)) Updater.Host(args[0]);
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try { Application.Run(new Setup()); }
        catch(Exception ex) { MessageBox.Show(Updater.Explain(ex),TitleText,MessageBoxButtons.OK,MessageBoxIcon.Error); }
    }

    internal static IEnumerable<string> Detect(string profileRoot) {
        var result=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if(!Directory.Exists(profileRoot)) return result;
        foreach(var profile in Directory.GetDirectories(profileRoot)) {
            if(!Path.GetFileName(profile).StartsWith("Profile ") && Path.GetFileName(profile)!="Default") continue;
            foreach(var file in new[]{"Secure Preferences","Preferences"}) {
                var path=Path.Combine(profile,file);
                if(!File.Exists(path)) continue;
                try {
                    var prefs=Updater.Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Updater.Utf8));
                    var extensions=(Dictionary<string,object>)prefs["extensions"];
                    var settings=(Dictionary<string,object>)extensions["settings"];
                    foreach(var kv in settings) {
                        var entry=kv.Value as Dictionary<string,object>;
                        if(entry==null || !entry.ContainsKey("location") || !Object.Equals(entry["location"],4) || !entry.ContainsKey("path")) continue;
                        var folder=entry["path"] as string;
                        try {
                            Updater.CheckFolder(folder);
                            if(Updater.Id(folder)!=kv.Key) continue;
                            Updater.Manifest(folder);
                            result.Add(folder);
                        } catch { /* Unrelated or unavailable extension. */ }
                    }
                } catch { /* Locked or unsupported profile: offer manual selection. */ }
            }
        }
        return result;
    }
    void LabelAt(string text,int top,int height,bool heading=false) {
        Controls.Add(new Label {Left=24,Top=top,Width=570,Height=height,Text=text,
            Font=heading?new Font("Segoe UI",16,FontStyle.Bold):Font});
    }
    internal Setup() {
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("release.zip"))
        using(var output=new MemoryStream()) {
            stream.CopyTo(output);
            package=output.ToArray();
        }
        var temp=Path.Combine(Path.GetTempPath(),"Oblachko-"+Guid.NewGuid().ToString("N"));
        try {version=Updater.Unpack(package,temp);beta=Updater.Beta(temp);}
        finally { if(Directory.Exists(temp)) Directory.Delete(temp,true); }
        Text=TitleText;
        StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=false;
        Font=new Font("Segoe UI",10);
        ClientSize=new Size(620,414);
        BackColor=Color.White;
        ForeColor=Color.FromArgb(25,47,71);
        LabelAt("Облачко  "+(beta??version.ToString()),20,45,true);
        LabelAt("Обновления из GitHub по кнопке в Яндекс Браузере. Помощник работает только во время проверки и установки. Права администратора не нужны.",68,56);
        LabelAt("Папка расширения",130,26);
        paths.SetBounds(24,160,452,30);
        paths.DropDownStyle=ComboBoxStyle.DropDownList;
        paths.DropDownWidth=760;
        var browse=new Button {Text="Обзор…",Left=485,Top=158,Width=108,Height=31};
        state.SetBounds(24,203,570,88);
        install.SetBounds(348,301,245,43);
        install.BackColor=Color.FromArgb(18,103,95);
        install.FlatStyle=FlatStyle.Flat;
        install.ForeColor=Color.White;
        remove.SetBounds(24,301,215,43);
        remove.Text="Удалить помощник";
        rollback.SetBounds(24,355,569,39);
        rollback.Text="Вернуться к предыдущей стабильной версии 2.0.2";
        rollback.Click+=delegate { Change(false,true); };
        Controls.AddRange(new Control[]{paths,browse,state,install,remove,rollback});
        browse.Click+=delegate {
            using(var dlg=new FolderBrowserDialog {Description="Выберите прежнюю папку extension с manifest.json",ShowNewFolderButton=false}) {
                if(dlg.ShowDialog()!=DialogResult.OK) return;
                if(!paths.Items.Contains(dlg.SelectedPath)) paths.Items.Add(dlg.SelectedPath);
                paths.SelectedItem=dlg.SelectedPath;
            }
        };
        paths.SelectedIndexChanged+=delegate { Inspect(); };
        install.Click+=delegate { Change(false); };
        remove.Click+=delegate { Change(true); };
        var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Yandex\YandexBrowser\User Data");
        foreach(string folder in Detect(root)) paths.Items.Add(folder);
        if(paths.Items.Count==0 || Directory.Exists(fresh) && !paths.Items.Contains(fresh)) paths.Items.Add(fresh);
        paths.SelectedIndex=0;
    }
    string Helper(string folder) { return Path.Combine(Updater.Home,"Updater",Updater.Id(folder)); }
    void Inspect() {
        string folder=(string)paths.SelectedItem;
        install.Enabled=false;
        restore=false;
        remove.Visible=false;
        rollback.Visible=false;
        try {
            Updater.CheckFolder(folder);
            remove.Visible=File.Exists(Path.Combine(Helper(folder),"host.json"));
            if(folder==fresh && (!Directory.Exists(folder) || !Directory.EnumerateFileSystemEntries(folder).Any())) {
                state.Text="Новая установка. Если «Облачко» уже подключено, нажмите «Обзор» и выберите его прежнюю папку extension, чтобы сохранить историю.";
                install.Text="Установить";
            } else {
                var current=Updater.Manifest(folder);
                rollback.Visible=version==current && Updater.CanRollback(folder);
                restore=beta==null && Updater.CanRestore(folder,version);
                if(current>version && !restore) throw new InvalidOperationException("Установлена более новая версия. Скачайте последний установщик.");
                state.Text="В папке версия "+(Updater.Beta(folder)??current.ToString())+". Файлы расширения будут заменены. История и настройки останутся в прежнем профиле. Сохраните открытые карточки.";
                install.Text=restore?"Вернуться на стабильную":current==version?"Настроить обновления":"Обновить и настроить";
            }
            install.Enabled=true;
        } catch { state.Text="Выберите действующую папку extension с manifest.json. Если установлена более новая версия, скачайте последний установщик."; }
    }
    void Change(bool uninstall,bool previous=false) {
        var folder=(string)paths.SelectedItem;
        try {
            if(uninstall) {
                if(MessageBox.Show("Отключить обновления по кнопке? Расширение и его история сохранятся.",Text,MessageBoxButtons.YesNo)!=DialogResult.Yes) return;
                Updater.Unregister(Helper(folder));
                Inspect();
                return;
            }
            bool existing=File.Exists(Path.Combine(folder,"manifest.json"));
            if(previous && MessageBox.Show("Сохраните открытые карточки. Вернуть 2.0.2 для всех профилей этой папки? Память изменений будет недоступна до обновления. Данные профиля сохранятся.",TitleText,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes) return;
            using(var gate=Updater.Lock(folder)) {
                if(previous) Updater.Rollback(folder);
                else Updater.Apply(folder,package,version,true,restore);
                Updater.Register(folder,Updater.Home,Application.ExecutablePath);
            }
            if(previous) {
                MessageBox.Show("Версия 2.0.2 восстановлена. Перезагрузите «Облачко» в browser://extensions и обновите рабочие вкладки.",TitleText);
                Close();
                return;
            }
            string message=existing?
                "Откройте browser://extensions и один раз перезагрузите «Облачко». Если браузер запросит доступ к помощнику, подтвердите его. Обновите рабочие вкладки.":
                "Откройте browser://extensions, включите режим разработчика и нажмите «Загрузить распакованное расширение». Выберите папку:\n\n"+folder;
            if(!existing) try { Clipboard.SetText(folder); message+="\n\nПуть скопирован."; } catch {}
            MessageBox.Show(message+"\n\nДальше: «Проверить обновления» → «Обновить и перезапустить расширение».",Text,MessageBoxButtons.OK,MessageBoxIcon.Information);
            Close();
        } catch(Exception e) { MessageBox.Show(Updater.Explain(e),Text,MessageBoxButtons.OK,MessageBoxIcon.Error); Inspect(); }
    }
}
