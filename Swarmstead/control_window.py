"""Native editor. Requires only Windows Python's bundled Tcl/Tk."""
import tkinter as tk
from tkinter import ttk, messagebox
from Swarmstead import control

PAPER, INK, GREEN, CREAM = "#fffbec", "#223c35", "#19594a", "#f2edd7"
ROLES = ("Coordinator","Tester","Maintainer","Verifier","Builder","Troubleshooter",
         "Systems","Designer","Reviewer","Performance","Developer","Documentation")


def open_window(root, budget):
    import lab
    app = tk.Tk()
    app.title("Swarmstead  •  Swarm Control")
    app.configure(bg=CREAM)
    app.option_add("*Font", "{Segoe UI} 10")
    style = ttk.Style(app)
    style.theme_use("clam")
    style.configure("TCombobox",fieldbackground="white",padding=4)
    style.configure("TNotebook.Tab",padding=(16,7),font=("Segoe UI",10,"bold"))
    style.map("TNotebook.Tab",background=[("selected",PAPER)],foreground=[("selected",GREEN)])

    def label(parent, text, size=10, bold=False, **kwargs):
        return tk.Label(parent,text=text,background=parent.cget("background"),fg=INK,
                        font=("Segoe UI",size,"bold" if bold else "normal"),**kwargs)

    def button(parent, title, call, primary=False):
        return tk.Button(parent,text=title,command=call,relief="flat",cursor="hand2",
                         padx=11,pady=5,bg=GREEN if primary else "#e8e1c4",
                         fg="white" if primary else INK,font=("Segoe UI",10,"bold"))

    def choice(parent, values, initial, width=9, editable=False):
        c = ttk.Combobox(parent,values=values,width=width,state="normal" if editable else "readonly")
        c.set(initial)
        return c

    def report_error(error):
        messagebox.showerror("Swarm Control",str(error),parent=app)

    tk.Label(app,text="Swarmstead    /    Swarm Control",bg=INK,fg=PAPER,
             font=("Segoe UI",16,"bold"),anchor="w",padx=20,pady=11).pack(fill="x")
    tabs = ttk.Notebook(app)
    tabs.pack(fill="both",expand=True,padx=15,pady=12)
    panel = tk.Frame(tabs,bg=PAPER,padx=14,pady=10)
    board = tk.Frame(tabs,bg=PAPER,padx=14,pady=12)
    tabs.add(panel,text="Server slots")
    tabs.add(board,text="Pinboard")
    config = control.settings(root)
    row = tk.Frame(panel,bg=PAPER)
    row.pack(fill="x")
    label(row,"Slots",bold=True).pack(side="left")
    count = choice(row,list(range(1,control.MAX_SLOTS+1)),config["slots"],3)
    count.pack(side="left",padx=(8,20))
    label(row,"Context per slot",bold=True).pack(side="left")
    contexts = {"Auto":0,"16K":16384,"24K":24576,"32K":32768}
    size = choice(row,list(contexts),next(k for k,v in contexts.items() if v==config["perSlot"]),6)
    size.pack(side="left",padx=(8,16))
    memory = label(row,"",10,True)
    memory.pack(side="left")
    auto = tk.Frame(panel,bg=PAPER)
    auto.pack(fill="x",pady=(6,0))
    label(auto,"Open to Auto",bold=True).pack(side="left",padx=(0,12))
    pool = []
    for n in range(1,control.MAX_SLOTS+1):
        value = tk.BooleanVar(value=n in config["auto"] or n>config["slots"])
        chk = tk.Checkbutton(auto,text=str(n),variable=value,bg=PAPER,fg=INK,activebackground=PAPER)
        chk.pack(side="left",padx=3)
        pool.append((value,chk))
    label(panel,"Untick a slot to reserve it for assigned agents. Agents on the same slot take turns.").pack(anchor="w")
    cards = tk.Frame(panel,bg=PAPER)
    cards.pack(fill="both",expand=True,pady=8)
    sheet = tk.PhotoImage(file=str(root/"Swarmstead/portraits.png"))
    faces, selectors = [], {}
    for n,name in enumerate(control.NAMES):
        col = n%3
        cards.columnconfigure(col,weight=1,uniform="agent")
        card = tk.Frame(cards,bg=CREAM,padx=7,pady=7)
        card.grid(row=n//3,column=col,padx=3,pady=3,sticky="nsew")
        face = tk.PhotoImage(width=128,height=128)
        x,y = (n%4)*128,(n//4)*128
        face.tk.call(str(face),"copy",str(sheet),"-from",x,y,x+128,y+128)
        faces.append(face.subsample(3,3))
        tk.Label(card,image=faces[-1],bg=INK).pack(side="left")
        c = choice(card,[],config["assignments"].get(name,"Auto"),5)
        c.pack(side="right",padx=(10,1))
        selectors[name] = c
        label(card,name,11,True).pack(anchor="w",padx=6)
        label(card,ROLES[n],9).pack(anchor="w",padx=6)
    label(panel,"Optional member overrides, e.g. @builder=2, @qa=1   ·   These take priority over portraits.",9).pack(anchor="w")
    overrides = ttk.Entry(panel)
    overrides.pack(fill="x",pady=4)
    overrides.insert(0,", ".join(k+"="+str(v) for k,v in config["assignments"].items() if k.startswith("@")))

    def refresh(event=None):
        n = int(count.get())
        for i,(var,chk) in enumerate(pool):
            chk.configure(state="normal" if i<n else "disabled")
        for selector in selectors.values():
            selector.configure(values=["Auto",*range(1,n+1)])
            if selector.get()!="Auto" and int(selector.get())>n:
                selector.set("Auto")
        per = control.context({"slots":n,"perSlot":contexts[size.get()]},budget)
        memory.configure(text=f"{per:,} × {n} = {per*n:,} tokens"+("   ·   Higher VRAM" if per*n>budget else ""))
    count.bind("<<ComboboxSelected>>",refresh)
    size.bind("<<ComboboxSelected>>",refresh)
    refresh()

    def save_slots():
        nonlocal config
        try:
            n = int(count.get())
            table = {k:int(c.get()) for k,c in selectors.items() if c.get()!="Auto"}
            for pair in overrides.get().split(","):
                if not pair.strip():
                    continue
                key,sep,v = pair.strip().partition("=")
                if not sep or not key.startswith("@") or not v.strip().isdigit():
                    raise ValueError("Use @member-id=number for each override.")
                if key.strip() in table:
                    raise ValueError(f"Choose only one slot for {key.strip()}.")
                table[key.strip()] = int(v)
            new = control.validate(dict(slots=n,perSlot=contexts[size.get()],assignments=table,
                                      auto=[i+1 for i,(value,_) in enumerate(pool[:n]) if value.get()]))
            unused = sorted(set(range(1,n+1)) - set(new["auto"]) - set(table.values()))
            if unused and not messagebox.askyesno("Unused capacity",
                    "No agent can use these reserved slots: " + ", ".join(map(str,unused)) +
                    ". They still consume model memory. Save anyway?",parent=app):
                return
            if control.settings(root)!=config:
                raise ValueError("Settings changed elsewhere. Reopen Swarm Control.")
            lab.save(root/"SwarmSlots.json",new)
            config = new
            slot_status.configure(text="Saved. Start a new Pi session to use these settings.")
        except (OSError,ValueError) as e:
            report_error(e)

    def preset():
        count.set("2")
        size.set("32K")
        for i,(var,_) in enumerate(pool):
            var.set(i!=0)
        for name,c in selectors.items():
            c.set("1" if name in ("Rowan","Alder") else "Auto")
        overrides.delete(0,"end")
        refresh()
        slot_status.configure(text="Preview only. Save to use this preset.")

    def single():
        count.set("1")
        size.set("Auto")
        for var,_ in pool:
            var.set(True)
        for c in selectors.values():
            c.set("Auto")
        overrides.delete(0,"end")
        refresh()
        slot_status.configure(text="Preview only. Save to use one slot.")

    actions = tk.Frame(panel,bg=PAPER)
    actions.pack(fill="x",pady=(5,0))
    button(actions,"Single slot",single).pack(side="left",padx=(0,6))
    button(actions,"Two-slot preset",preset).pack(side="left")
    button(actions,"Save slots",save_slots,True).pack(side="right")
    slot_status = label(actions,"Slot changes apply at the next Pi launch.",9)
    slot_status.pack(side="left",padx=12)

    label(board,"Notes for the swarm",15,True).pack(anchor="w")
    label(board,"Saved pins reach the selected agents on their next model request. They do not wake parked agents.").pack(anchor="w")
    label(board,"Pins persist across sessions and can appear in local run history. Keep credentials out.",9).pack(anchor="w")
    pins = control.notes(root)["pins"]
    listing = tk.Listbox(board,height=9,activestyle="none",exportselection=False,selectbackground=GREEN,
                         bg=CREAM,fg=INK,borderwidth=0,highlightthickness=1,highlightbackground="#c9be9f")
    listing.pack(fill="both",expand=True,pady=10)
    edit = tk.Frame(board,bg=PAPER)
    edit.pack(fill="x")
    label(edit,"For",bold=True).pack(side="left")
    recipient = choice(edit,["Everyone",*control.NAMES],"Everyone",18,True)
    recipient.pack(side="left",padx=10)
    label(edit,"Choose a character or type an @member-id.",9).pack(side="left")
    note = tk.Text(board,height=5,wrap="word",padx=7,pady=7,bg="#fff3bd",fg=INK)
    note.pack(fill="x",pady=9)
    state = label(board,"",9)
    state.pack(anchor="w")

    def counts(event=None):
        if event:
            if not note.edit_modified():
                return
            note.edit_modified(False)
        selected = listing.curselection()
        length = len(note.get("1.0","end-1c").strip())
        total = sum(len(p["text"]) for i,p in enumerate(pins) if i not in selected) + length
        number = len(pins) + int(bool(length) and not selected)
        mode = "Editing selected pin" if selected else "New pin"
        state.configure(text=f"{mode}   ·   {length} / 500 characters   ·   {number} / 12 pins   ·   {total:,} / 2,400 total",
                        fg="#9c3917" if length>500 or number>12 or total>2400 else INK)

    def select(event=None):
        selected = listing.curselection()
        pin = pins[selected[0]] if selected else dict(to="Everyone",text="")
        recipient.set(pin["to"])
        note.delete("1.0","end")
        note.insert("1.0",pin["text"])
        note.edit_modified(False)
        counts()

    def new_pin():
        listing.selection_clear(0,"end")
        select()
        note.focus_set()

    def redraw():
        listing.delete(0,"end")
        for p in pins:
            listing.insert("end","  "+p["to"]+"   /   "+" ".join(p["text"].split())[:80])
        new_pin()

    def reload_board():
        nonlocal pins
        try:
            pins = control.notes(root)["pins"]
            redraw()
        except (ValueError,OSError) as e:
            report_error(e)

    def save_pin(remove=False):
        nonlocal pins
        try:
            selected = listing.curselection()
            updated = pins.copy()
            if remove:
                if not selected:
                    raise ValueError("Select a pin first.")
                if not messagebox.askyesno("Remove pin","Remove this note for "+pins[selected[0]]["to"]+"?",parent=app):
                    return
                updated.pop(selected[0])
            else:
                pin = dict(to=recipient.get().strip(),text=note.get("1.0","end").strip())
                if selected:
                    updated[selected[0]]=pin
                else:
                    updated.append(pin)
            data = control.board(dict(control.EMPTY,pins=updated))
            if control.notes(root)["pins"]!=pins:
                raise ValueError("Another window edited the board. Copy your draft, then reload.")
            lab.save(root/"Pinboard.json",data)
            pins=updated
            redraw()
            state.configure(text=f"Saved  ·  {len(pins)} of 12 pins  ·  {sum(len(p['text']) for p in pins)} of 2,400 characters")
        except (OSError,ValueError) as e:
            report_error(e)
    listing.bind("<<ListboxSelect>>",select)
    note.bind("<<Modified>>",counts)
    redraw()
    for name,handler in (("New pin",new_pin),("Remove selected",lambda:save_pin(True)),("Reload",reload_board)):
        button(board,name,handler).pack(side="left",padx=(0,6),pady=6)
    button(board,"Save pin",save_pin,True).pack(side="right")
    app.update_idletasks()
    app.minsize(app.winfo_reqwidth(),app.winfo_reqheight())
    app.mainloop()
