/** Lists for the moments when something is easily forgotten. */
export const CHECKLISTS: { id: string; title: string; items: string[] }[] = [
  {
    id: 'leave', title: 'Before you drive off',
    items: [
      'Gas valve closed', 'Roof hatches and pop-top closed', 'Hook-up cable unplugged and stowed', 'Step folded in', 'Fridge, drawers and doors locked',
      'Waste water valve closed', 'Seats turned to the front', 'Loose things stowed', 'Awning in', 'Chocks removed', 'One walk around the van',
    ],
  },
  {
    id: 'arrive', title: 'When you arrive',
    items: [
      'Signs read, also the small plate below', 'Nose towards the exit, way out clear', 'Level enough to sleep', 'Handbrake on, gear in',
      'Carbon monoxide alarm on', 'Nothing outside where camping is not allowed', 'Somebody knows where you are',
    ],
  },
  {
    id: 'winter', title: 'Winter and mountains',
    items: [
      'Propane in the bottle, butane does not work in the cold', 'Outside tanks drained or heated', 'Diesel filled up in the mountains, where it is winter grade',
      'Chains tried on once at home', 'Shovel inside the van', 'Heater exhaust and roof vents free of snow', 'Carbon monoxide alarm tested',
      'Mats on the windscreen', 'Short airing twice a day against damp', 'Handbrake off and gear in when it freezes hard, with chocks',
    ],
  },
  {
    id: 'pack', title: 'Things people miss on day one',
    items: ['Adapter for the hook-up (blue CEE)', 'Hose with adapters for taps', 'Level blocks', 'Gloves for the dump station', 'Head torch', 'Tape and cable ties', 'Fire extinguisher and blanket', 'First aid kit', 'Vest for everybody on board', 'Coins for showers and machines'],
  },
]
