//+------------------------------------------------------------------+
//| ExportCalendarAll.mq5 (ChartLab)                                 |
//| Writes MT5's whole economic calendar (high, medium, low) to      |
//| MQL5\Files\chartlab_calendar_all.csv as                          |
//| unix_time,currency,impact,event. Also writes the server-vs-UTC   |
//| offset at run time so the converter can check the time zone.     |
//| Drag onto any chart once. It only reads, it never trades.        |
//+------------------------------------------------------------------+
#property version   "1.00"
#property script_show_inputs

input datetime FromDate = D'2012.01.01 00:00';
input string   OutFile  = "chartlab_calendar_all.csv";

void OnStart()
{
   datetime to = TimeCurrent() + 60 * 86400;
   int h = FileOpen(OutFile, FILE_WRITE | FILE_CSV | FILE_ANSI, ',');
   if(h == INVALID_HANDLE) { Print("ExportCalendarAll: can't open ", OutFile, " (", GetLastError(), ")"); return; }
   FileWrite(h, "#offset", (long)(TimeTradeServer() - TimeGMT()), "", "");
   FileWrite(h, "time", "currency", "impact", "event");
   int written = 0;
   // Read a year at a time: one huge request can fail.
   for(datetime from = FromDate; from < to && !IsStopped(); from += 365 * 86400)
   {
      datetime upto = MathMin(from + 365 * 86400, to);
      MqlCalendarValue values[];
      int n = 0;
      for(int attempt = 0; attempt < 30 && !IsStopped(); attempt++)
      {
         n = CalendarValueHistory(values, from, upto);
         if(n > 0) break;
         Sleep(2000);
      }
      for(int i = 0; i < n; i++)
      {
         MqlCalendarEvent ev;
         if(!CalendarEventById(values[i].event_id, ev)) continue;
         if(ev.importance == CALENDAR_IMPORTANCE_NONE) continue;
         MqlCalendarCountry c;
         if(!CalendarCountryById(ev.country_id, c)) continue;
         string imp = ev.importance == CALENDAR_IMPORTANCE_HIGH ? "High" : ev.importance == CALENDAR_IMPORTANCE_MODERATE ? "Medium" : "Low";
         FileWrite(h, (long)values[i].time, c.currency, imp, ev.name);
         written++;
      }
      PrintFormat("ExportCalendarAll: %s done, %d events so far", TimeToString(from, TIME_DATE), written);
   }
   FileClose(h);
   Print("ExportCalendarAll: wrote ", written, " events to MQL5\\Files\\", OutFile);
   Alert("ChartLab news export finished: ", written, " events. You can close this message.");
}
